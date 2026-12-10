import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, In, IsNull, Not, Repository } from 'typeorm';

import { AuthUser } from '../../common/decorators/auth.decorators';
import { paginate, Paginated, PaginationQueryDto } from '../../common/dto/pagination.dto';
import {
  BookingStatus,
  DispatchState,
  EXPERT_DECLINED_REASON,
  ExpertStatus,
  UserRole,
} from '../../common/enums';
import { escapeLike } from '../../common/utils/sql.util';
import { RedisService } from '../../redis/redis.service';
import { CatalogService } from '../catalog/catalog.service';
import { WalletService } from '../wallet/wallet.service';
import { DispatchService } from '../dispatch/dispatch.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeService } from '../realtime/realtime.service';
import { ExpertProfile } from '../experts/expert-profile.entity';
import { User } from '../users/user.entity';
import { Booking } from './booking.entity';
import {
  AdminBookingsQueryDto,
  BookingView,
  CancelBookingDto,
  CreateBookingDto,
  ListBookingsQueryDto,
  RateBookingDto,
  ReorderBookingDto,
} from './dto/booking.dto';

const ADMIN_VIEWER: AuthUser = { sub: '', role: UserRole.ADMIN, phone: '' };
const ACTIVE_STATUSES = [
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
  BookingStatus.ON_THE_WAY,
  BookingStatus.ARRIVED,
  BookingStatus.IN_PROGRESS,
];
/** Statuses in which the two sides may see each other's phone number. */
const CONTACT_STATUSES = [
  BookingStatus.CONFIRMED,
  BookingStatus.ON_THE_WAY,
  BookingStatus.ARRIVED,
  BookingStatus.IN_PROGRESS,
];
const MIN_LEAD_MINUTES = 60;
const MAX_DAYS_AHEAD = 60;
const BOOKING_CODE_START = 20000;

/** Allowed status changes per actor. */
const EXPERT_TRANSITIONS: Record<
  'accept' | 'reject' | 'depart' | 'arrive' | 'start' | 'complete',
  [BookingStatus, BookingStatus]
> = {
  accept: [BookingStatus.PENDING, BookingStatus.CONFIRMED],
  /** Declining cancels the request (nothing is left hanging for the customer). */
  reject: [BookingStatus.PENDING, BookingStatus.CANCELLED],
  /** Leaves for the customer: live tracking starts. */
  depart: [BookingStatus.CONFIRMED, BookingStatus.ON_THE_WAY],
  arrive: [BookingStatus.ON_THE_WAY, BookingStatus.ARRIVED],
  start: [BookingStatus.ARRIVED, BookingStatus.IN_PROGRESS],
  complete: [BookingStatus.IN_PROGRESS, BookingStatus.COMPLETED],
};
/** Which timestamp column records reaching a status. */
const STAGE_COLUMN: Partial<Record<BookingStatus, keyof Booking>> = {
  [BookingStatus.CONFIRMED]: 'confirmedAt',
  [BookingStatus.ON_THE_WAY]: 'onTheWayAt',
  [BookingStatus.ARRIVED]: 'arrivedAt',
  [BookingStatus.IN_PROGRESS]: 'startedAt',
  [BookingStatus.COMPLETED]: 'completedAt',
};
export type ExpertAction = keyof typeof EXPERT_TRANSITIONS;

/** Case/space-insensitive key so typed area names still match the expert's list. */
const normalizeArea = (area: string): string => area.trim().replace(/\s+/g, ' ').toLowerCase();

@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);

  constructor(
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    @InjectRepository(ExpertProfile) private readonly experts: Repository<ExpertProfile>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly catalog: CatalogService,
    private readonly dispatch: DispatchService,
    private readonly wallet: WalletService,
    private readonly realtime: RealtimeService,
    private readonly redis: RedisService,
    private readonly dataSource: DataSource,
    private readonly notifications: NotificationsService,
  ) {}

  async create(customerId: string, dto: CreateBookingDto): Promise<BookingView> {
    const service = await this.catalog.findService(dto.serviceId);
    const start = new Date(dto.scheduledAt);
    this.assertSchedulable(start);
    const end = new Date(start.getTime() + service.durationMinutes * 60_000);

    // The visit location: what the request says, otherwise the customer's saved profile.
    const customer = await this.users.findOneByOrFail({ id: customerId });
    const governorate = dto.governorate ?? customer.governorate;
    if (!governorate) throw new BadRequestException('حددي المحافظة أولاً');
    const hasOwnPoint = dto.latitude !== undefined && dto.longitude !== undefined;
    const latitude = hasOwnPoint ? dto.latitude! : customer.latitude;
    const longitude = hasOwnPoint ? dto.longitude! : customer.longitude;

    let expertUserId: string | null = null;
    if (dto.expertId) {
      const expert = await this.experts.findOne({
        where: { id: dto.expertId },
        relations: { services: true, user: true },
      });
      if (!expert || expert.status !== ExpertStatus.APPROVED) {
        throw new NotFoundException('الخبيرة غير متاحة');
      }
      if (!expert.services.some((s) => s.id === service.id)) {
        throw new BadRequestException('الخبيرة لا تقدم هذه الخدمة');
      }
      const wanted = normalizeArea(dto.area);
      if (!expert.serviceAreas.some((a) => normalizeArea(a) === wanted)) {
        throw new BadRequestException('الخبيرة لا تغطي منطقتج، اختاري خبيرة ثانية');
      }
      if (expert.user.governorate && expert.user.governorate !== governorate) {
        throw new BadRequestException('الخبيرة من محافظة ثانية، اختاري خبيرة بمحافظتج');
      }
      // A request only goes to an expert whose wallet covers a share of the price.
      if (expert.walletBalance < this.wallet.required(service.price)) {
        throw new NotFoundException('الخبيرة غير متاحة حالياً، اختاري خبيرة ثانية');
      }
      expertUserId = expert.userId;
    }

    // A short Redis lock stops two customers grabbing the same slot at the same moment.
    const lockKey = `lock:expert:${expertUserId ?? 'unassigned'}`;
    const locked = await this.redis.client.set(lockKey, customerId, 'EX', 10, 'NX');
    if (!locked) throw new ConflictException('الخبيرة تستقبل حجزاً الآن، حاولي بعد ثوانٍ');

    try {
      if (expertUserId && (await this.hasOverlap(expertUserId, start, end))) {
        throw new ConflictException('هذا الموعد محجوز، اختاري وقتاً ثانياً');
      }
      const code = await this.nextCode();
      const booking = await this.bookings.save(
        this.bookings.create({
          code,
          customerId,
          expertId: expertUserId,
          serviceId: service.id,
          scheduledAt: start,
          durationMinutes: service.durationMinutes,
          price: service.price,
          area: dto.area,
          address: dto.address,
          governorate,
          latitude,
          longitude,
          notes: dto.notes ?? null,
          status: BookingStatus.PENDING,
          dispatchState: DispatchState.NONE,
        }),
      );
      await this.invalidateStats();
      this.notifications.toAdmins(
        'booking_new',
        'حجز جديد',
        `طلب جديد ${booking.code} بانتظار المتابعة`,
        { bookingId: booking.id },
      );
      // No expert chosen → Misk finds one: nearest first, then widening rings.
      if (!expertUserId) await this.startDispatch(booking.id);
      else this.realtime.publishBooking(booking);
      return this.findView(booking.id, { sub: customerId, role: UserRole.CUSTOMER, phone: '' });
    } finally {
      await this.redis.del(lockKey);
    }
  }

  async listMine(user: AuthUser, query: ListBookingsQueryDto): Promise<Paginated<BookingView>> {
    const ownerColumn = user.role === UserRole.EXPERT ? 'expertId' : 'customerId';
    // An expert's "declined" list: requests she turned down (now cancelled with that reason;
    // older ones carry the rejected status).
    const declined =
      user.role === UserRole.EXPERT && query.declined
        ? [
            { expertId: user.sub, status: BookingStatus.REJECTED },
            {
              expertId: user.sub,
              status: BookingStatus.CANCELLED,
              cancelReason: EXPERT_DECLINED_REASON,
            },
          ]
        : null;
    const [items, total] = await this.bookings.findAndCount({
      where: declined ?? {
        [ownerColumn]: user.sub,
        ...(query.status ? { status: query.status } : {}),
        ...(query.active && !query.status ? { status: In(ACTIVE_STATUSES) } : {}),
      },
      relations: { service: true, customer: true, expert: { expertProfile: true } },
      order: { scheduledAt: 'DESC' },
      skip: query.skip,
      take: query.limit,
    });
    return paginate(
      items.map((b) => this.toView(b, user)),
      total,
      query,
    );
  }

  /** Expert: the ratings customers gave her, newest first, with her overall average. */
  async reviewsFor(expertUserId: string, query: PaginationQueryDto) {
    const [rows, total] = await this.bookings.findAndCount({
      where: { expertId: expertUserId, status: BookingStatus.COMPLETED, rating: Not(IsNull()) },
      relations: { service: true, customer: true },
      order: { completedAt: 'DESC', createdAt: 'DESC' },
      skip: query.skip,
      take: query.limit,
    });
    const profile = await this.experts.findOne({
      where: { userId: expertUserId },
      select: { id: true, ratingAverage: true, ratingCount: true },
    });
    return {
      ...paginate(
        rows.map((b) => ({
          id: b.id,
          code: b.code,
          rating: b.rating,
          review: b.review,
          tags: b.ratingTags,
          serviceName: b.service.name,
          customerName: b.customer.fullName,
          at: b.completedAt ?? b.scheduledAt,
        })),
        total,
        query,
      ),
      summary: {
        average: Number(profile?.ratingAverage ?? 0),
        count: profile?.ratingCount ?? 0,
      },
    };
  }

  async listAll(query: AdminBookingsQueryDto): Promise<Paginated<BookingView>> {
    const qb = this.bookings
      .createQueryBuilder('b')
      .innerJoinAndSelect('b.service', 'service')
      .innerJoinAndSelect('b.customer', 'customer')
      .leftJoinAndSelect('b.expert', 'expert')
      .leftJoinAndSelect('expert.expertProfile', 'expertProfile')
      .orderBy('b.createdAt', 'DESC')
      .skip(query.skip)
      .take(query.limit);

    if (query.status) qb.andWhere('b.status = :status', { status: query.status });
    if (query.q) {
      const like = `%${escapeLike(query.q)}%`;
      qb.andWhere(
        new Brackets((w) =>
          w
            .where('b.code ILIKE :like', { like })
            .orWhere('customer.fullName ILIKE :like')
            .orWhere('expert.fullName ILIKE :like')
            .orWhere('service.name ILIKE :like'),
        ),
      );
    }

    const [items, total] = await qb.getManyAndCount();
    return paginate(
      items.map((b) => this.toView(b, ADMIN_VIEWER)),
      total,
      query,
    );
  }

  /** All-time counts per status (dashboard filters / KPIs). */
  async countByStatus(): Promise<Record<BookingStatus, number>> {
    const rows = await this.bookings
      .createQueryBuilder('b')
      .select('b.status', 'status')
      .addSelect('COUNT(*)::int', 'count')
      .groupBy('b.status')
      .getRawMany<{ status: BookingStatus; count: number }>();
    const result = Object.fromEntries(Object.values(BookingStatus).map((s) => [s, 0])) as Record<
      BookingStatus,
      number
    >;
    for (const row of rows) result[row.status] = row.count;
    return result;
  }

  /** Admin: give an unassigned (or re-assign a pending) booking to an approved expert. */
  async assignExpert(id: string, expertProfileId: string): Promise<BookingView> {
    const booking = await this.loadFor(id, ADMIN_VIEWER);
    if (booking.status !== BookingStatus.PENDING) {
      throw new ConflictException('يمكن إسناد الحجوزات المعلّقة فقط');
    }
    const expert = await this.experts.findOne({
      where: { id: expertProfileId, status: ExpertStatus.APPROVED },
      relations: { user: true },
    });
    if (!expert) throw new NotFoundException('الخبيرة غير متاحة');

    const end = new Date(booking.scheduledAt.getTime() + booking.durationMinutes * 60_000);
    if (await this.hasOverlap(expert.userId, booking.scheduledAt, end, booking.id)) {
      throw new ConflictException('الخبيرة عندها حجز بنفس الوقت');
    }

    booking.expertId = expert.userId;
    booking.expert = expert.user;
    await this.bookings.save(booking);
    await this.dispatch.stop(booking.id, DispatchState.ASSIGNED);
    this.realtime.publishBooking(booking);
    return this.toView(booking, ADMIN_VIEWER);
  }

  async adminCancel(id: string, reason?: string): Promise<BookingView> {
    const booking = await this.loadFor(id, ADMIN_VIEWER);
    if (!booking.status || !ACTIVE_STATUSES.includes(booking.status)) {
      throw new ConflictException('لا يمكن إلغاء هذا الحجز بحالته الحالية');
    }
    booking.status = BookingStatus.CANCELLED;
    booking.cancelReason = reason ?? 'ألغي من الإدارة';
    await this.bookings.save(booking);
    await this.dispatch.stop(booking.id);
    await this.invalidateStats();
    this.realtime.publishBooking(booking);
    return this.toView(booking, ADMIN_VIEWER);
  }

  async findView(id: string, user: AuthUser): Promise<BookingView> {
    const booking = await this.loadFor(id, user);
    return this.toView(booking, user);
  }

  async cancel(id: string, user: AuthUser, dto: CancelBookingDto): Promise<BookingView> {
    const booking = await this.loadFor(id, user);
    if (![BookingStatus.PENDING, BookingStatus.CONFIRMED].includes(booking.status)) {
      throw new ConflictException('لا يمكن إلغاء هذا الحجز بحالته الحالية');
    }
    booking.status = BookingStatus.CANCELLED;
    booking.cancelReason = dto.reason ?? null;
    await this.bookings.save(booking);
    await this.dispatch.stop(booking.id);
    await this.invalidateStats();
    this.realtime.publishBooking(booking);
    return this.toView(booking, user);
  }

  async expertAction(id: string, user: AuthUser, action: ExpertAction): Promise<BookingView> {
    const booking = await this.loadFor(id, user);
    if (booking.expertId !== user.sub) throw new ForbiddenException('هذا الحجز غير مسند إليج');

    const [from, to] = EXPERT_TRANSITIONS[action];
    if (booking.status !== from) {
      throw new ConflictException('لا يمكن تنفيذ هذا الإجراء على الحجز بحالته الحالية');
    }
    if (action === 'accept') await this.wallet.assertCanTake(user.sub, booking.price);

    let commission: { amount: number; balance: number } | null = null;
    await this.dataSource.transaction(async (manager) => {
      if (to === BookingStatus.COMPLETED) {
        // Only one of two simultaneous "complete" requests gets past this line.
        const claimed = await manager.update(Booking, { id: booking.id, status: from }, { status: to });
        if (!claimed.affected) {
          throw new ConflictException('لا يمكن تنفيذ هذا الإجراء على الحجز بحالته الحالية');
        }
        commission = await this.wallet.chargeCommission(manager, booking, user.sub);
      }
      booking.status = to;
      if (action === 'reject') booking.cancelReason = EXPERT_DECLINED_REASON;
      const stage = STAGE_COLUMN[to];
      if (stage) (booking as unknown as Record<string, unknown>)[stage] = new Date();
      if (to === BookingStatus.COMPLETED) {
        await manager.increment(ExpertProfile, { userId: user.sub }, 'completedBookings', 1);
      }
      await manager.save(booking);
    });
    await this.invalidateStats();
    this.realtime.publishBooking(booking);
    // The type is restated because TypeScript cannot see the assignment inside the callback.
    const charged = commission as { amount: number; balance: number } | null;
    if (charged) {
      this.notifications.toUser(
        user.sub,
        'wallet',
        'تم خصم عمولة الطلب',
        `${charged.amount.toLocaleString('en-US')} د.ع عن الحجز ${booking.code} · الرصيد الحالي ${charged.balance.toLocaleString('en-US')} د.ع`,
      );
    }
    return this.toView(booking, user);
  }

  async rate(id: string, user: AuthUser, dto: RateBookingDto): Promise<BookingView> {
    const booking = await this.loadFor(id, user);
    if (booking.customerId !== user.sub) throw new ForbiddenException();
    if (booking.status !== BookingStatus.COMPLETED) {
      throw new ConflictException('تقدرين تقيّمين الحجز بعد اكتماله');
    }
    if (booking.rating !== null) throw new ConflictException('قيّمتِ هذا الحجز مسبقاً');

    await this.dataSource.transaction(async (manager) => {
      booking.rating = dto.rating;
      booking.review = dto.review ?? null;
      booking.ratingTags = dto.tags ?? [];
      await manager.save(booking);
      if (booking.expertId) {
        // Incremental average: new = (avg * n + rating) / (n + 1)
        await manager
          .createQueryBuilder()
          .update(ExpertProfile)
          .set({
            ratingAverage: () =>
              `ROUND((rating_average * rating_count + :rating) / (rating_count + 1), 2)`,
            ratingCount: () => 'rating_count + 1',
          })
          .where('user_id = :userId', { userId: booking.expertId })
          .setParameter('rating', dto.rating)
          .execute();
      }
    });
    return this.toView(booking, user);
  }

  /**
   * "Order again": copies service, place and notes of an earlier booking.
   * With `sameExpert` the previous expert is asked first; if she is no longer
   * approved, the automatic search takes over.
   */
  async reorder(id: string, customerId: string, dto: ReorderBookingDto): Promise<BookingView> {
    const old = await this.bookings.findOne({ where: { id, customerId } });
    if (!old) throw new NotFoundException('الحجز غير موجود');
    if (ACTIVE_STATUSES.includes(old.status)) {
      throw new ConflictException('هذا الحجز لسا شغال، تقدرين تعيدينه بعد ما يخلص');
    }

    let expertId: string | undefined;
    if (dto.sameExpert && old.expertId) {
      const profile = await this.experts.findOne({ where: { userId: old.expertId } });
      if (profile?.status === ExpertStatus.APPROVED) expertId = profile.id;
    }

    return this.create(customerId, {
      serviceId: old.serviceId,
      scheduledAt: dto.scheduledAt,
      area: old.area,
      address: old.address,
      notes: old.notes ?? undefined,
      governorate: old.governorate ?? undefined,
      latitude: old.latitude ?? undefined,
      longitude: old.longitude ?? undefined,
      expertId,
    });
  }

  // ── Automatic dispatch (expert side) ───────────────────

  offersFor(expertUserId: string) {
    return this.dispatch.listOffers(expertUserId);
  }

  async acceptOffer(offerId: string, user: AuthUser): Promise<BookingView> {
    const bookingId = await this.dispatch.accept(offerId, user.sub);
    return this.findView(bookingId, user);
  }

  declineOffer(offerId: string, user: AuthUser): Promise<void> {
    return this.dispatch.decline(offerId, user.sub);
  }

  // ── Helpers ────────────────────────────────────────────

  /** Starting the search must never fail the booking itself: the background tick retries. */
  private async startDispatch(bookingId: string): Promise<void> {
    try {
      await this.dispatch.start(bookingId);
    } catch (error) {
      this.logger.error(`could not start dispatch for ${bookingId}: ${(error as Error).message}`);
    }
  }

  private async loadFor(id: string, user: AuthUser): Promise<Booking> {
    const booking = await this.bookings.findOne({
      where: { id },
      relations: { service: true, customer: true, expert: { expertProfile: true } },
    });
    if (!booking) throw new NotFoundException('الحجز غير موجود');
    const isOwner = booking.customerId === user.sub || booking.expertId === user.sub;
    if (!isOwner && user.role !== UserRole.ADMIN) throw new NotFoundException('الحجز غير موجود');
    return booking;
  }

  private assertSchedulable(start: Date): void {
    const now = Date.now();
    if (Number.isNaN(start.getTime())) throw new BadRequestException('موعد الحجز غير صحيح');
    if (start.getTime() < now + MIN_LEAD_MINUTES * 60_000) {
      throw new BadRequestException('اختاري موعداً بعد ساعة على الأقل من الآن');
    }
    if (start.getTime() > now + MAX_DAYS_AHEAD * 24 * 3600_000) {
      throw new BadRequestException(`تقدرين تحجزين لغاية ${MAX_DAYS_AHEAD} يوم قدام`);
    }
  }

  /**
   * Next booking code (MK-20001, …). The counter lives in Redis, so if Redis was
   * reset it would hand out codes that already exist in the database. Each code is
   * checked, and the counter is re-synced from the highest stored code when it lags.
   */
  private async nextCode(): Promise<string> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const sequence = await this.redis.client.incr('seq:booking');
      const code = `MK-${BOOKING_CODE_START + sequence}`;
      if (!(await this.bookings.exists({ where: { code } }))) return code;

      const row = await this.bookings
        .createQueryBuilder('b')
        .select('MAX(CAST(SUBSTRING(b.code FROM 4) AS INTEGER))', 'max')
        .where("b.code ~ '^MK-[0-9]+$'")
        .getRawOne<{ max: number | null }>();
      const highest = Number(row?.max ?? 0) - BOOKING_CODE_START;
      if (highest > sequence) await this.redis.client.set('seq:booking', String(highest));
    }
    throw new ConflictException('تعذر إنشاء رقم الحجز، حاولي مرة ثانية');
  }

  private async hasOverlap(
    expertUserId: string,
    start: Date,
    end: Date,
    ignoreBookingId?: string,
  ): Promise<boolean> {
    const qb = this.bookings
      .createQueryBuilder('b')
      .where('b.expert_id = :expertUserId', { expertUserId })
      .andWhere('b.status IN (:...statuses)', { statuses: ACTIVE_STATUSES })
      .andWhere('b.scheduled_at < :end', { end })
      .andWhere("b.scheduled_at + (b.duration_minutes * INTERVAL '1 minute') > :start", { start });
    if (ignoreBookingId) qb.andWhere('b.id <> :ignoreBookingId', { ignoreBookingId });
    return (await qb.getCount()) > 0;
  }

  private async invalidateStats(): Promise<void> {
    await this.redis.delByPrefix('stats:');
  }

  private toView(b: Booking, viewer: AuthUser): BookingView {
    const contactShared = CONTACT_STATUSES.includes(b.status);
    const isAdmin = viewer.role === UserRole.ADMIN;
    return {
      id: b.id,
      code: b.code,
      status: b.status,
      dispatchState: b.dispatchState,
      scheduledAt: b.scheduledAt,
      durationMinutes: b.durationMinutes,
      price: b.price,
      area: b.area,
      address: b.address,
      notes: b.notes,
      cancelReason: b.cancelReason,
      rating: b.rating,
      review: b.review,
      ratingTags: b.ratingTags ?? [],
      createdAt: b.createdAt,
      timeline: {
        createdAt: b.createdAt,
        confirmedAt: b.confirmedAt,
        onTheWayAt: b.onTheWayAt,
        arrivedAt: b.arrivedAt,
        startedAt: b.startedAt,
        completedAt: b.completedAt,
      },
      ...(isAdmin ||
      viewer.role === UserRole.CUSTOMER ||
      (viewer.role === UserRole.EXPERT && contactShared)
        ? { location: { governorate: b.governorate, latitude: b.latitude, longitude: b.longitude } }
        : {}),
      service: { id: b.service.id, name: b.service.name },
      customer: {
        id: b.customer.id,
        fullName: b.customer.fullName,
        ...(isAdmin || (viewer.role === UserRole.EXPERT && contactShared)
          ? { phone: b.customer.phone }
          : {}),
      },
      expert: b.expert
        ? {
            id: b.expert.id,
            profileId: b.expert.expertProfile?.id ?? null,
            fullName: b.expert.fullName,
            avatarUrl: b.expert.avatarUrl,
            ...(isAdmin || (viewer.role === UserRole.CUSTOMER && contactShared)
              ? { phone: b.expert.phone }
              : {}),
          }
        : null,
    };
  }
}
