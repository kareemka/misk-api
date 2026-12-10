import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';

import { BookingStatus, DispatchState, ExpertStatus, OfferStatus } from '../../common/enums';
import { haversineKm } from '../../common/utils/geo.util';
import { AppConfig } from '../../config/configuration';
import { RedisService } from '../../redis/redis.service';
import { Booking } from '../bookings/booking.entity';
import { RealtimeService } from '../realtime/realtime.service';
import { ExpertProfile } from '../experts/expert-profile.entity';
import { BookingOffer } from './booking-offer.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { WalletService } from '../wallet/wallet.service';
import { Candidate, nextWave } from './dispatch.util';

const ACTIVE_STATUSES = [
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
  BookingStatus.ON_THE_WAY,
  BookingStatus.ARRIVED,
  BookingStatus.IN_PROGRESS,
];
/** Redis sorted set: member = booking id, score = when its current wave expires (ms). */
const DUE_KEY = 'dispatch:due';

/** What an expert sees for a request sent to her. The exact address stays hidden until she accepts. */
export interface OfferView {
  id: string;
  expiresAt: Date;
  distanceKm: number | null;
  booking: {
    id: string;
    code: string;
    service: { id: string; name: string };
    scheduledAt: Date;
    durationMinutes: number;
    price: number;
    area: string;
    governorate: string | null;
    notes: string | null;
  };
}

/**
 * Automatic request dispatch.
 *
 * A booking without a chosen expert is offered, in widening rings around the
 * customer, to the nearest available experts of the same governorate:
 *
 *   ring 1 (e.g. 3 km) → nobody answers/accepts → ring 2 (6 km) → … → whole governorate.
 *
 * Each wave goes to `waveSize` experts at once; the first to accept wins.
 * A background tick expires unanswered offers and moves to the next wave.
 */
@Injectable()
export class DispatchService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DispatchService.name);
  private readonly options: AppConfig['dispatch'];
  private timer?: NodeJS.Timeout;

  constructor(
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    @InjectRepository(BookingOffer) private readonly offers: Repository<BookingOffer>,
    @InjectRepository(ExpertProfile) private readonly profiles: Repository<ExpertProfile>,
    private readonly redis: RedisService,
    private readonly dataSource: DataSource,
    private readonly realtime: RealtimeService,
    private readonly wallet: WalletService,
    private readonly notifications: NotificationsService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.options = config.get('dispatch', { infer: true });
  }

  /** Radii in km, nearest first, always ending with an unlimited ring. */
  private get radii(): number[] {
    return [...this.options.ringsKm, Infinity];
  }

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    void this.recover();
    this.timer = setInterval(() => void this.tick(), this.options.tickMs);
    this.timer.unref();
  }

  /** After a restart (or a Redis flush) re-queue searches that were in progress. One query, once. */
  private async recover(): Promise<void> {
    try {
      const rows = await this.bookings.find({
        where: { dispatchState: DispatchState.SEARCHING },
        select: { id: true },
      });
      for (const { id } of rows) await this.redis.client.zadd(DUE_KEY, 'NX', Date.now(), id);
    } catch (error) {
      this.logger.error(`dispatch recovery failed: ${(error as Error).message}`);
    }
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  // ── Starting / stopping ────────────────────────────────

  /** Begins the automatic search for a booking that has no expert yet. */
  async start(bookingId: string): Promise<void> {
    await this.bookings.update(
      { id: bookingId },
      { dispatchState: DispatchState.SEARCHING, dispatchRing: 0 },
    );
    await this.advance(bookingId);
  }

  /** Withdraws every open offer (booking cancelled or assigned by an admin). */
  async stop(bookingId: string, state: DispatchState = DispatchState.NONE): Promise<void> {
    await this.offers.update(
      { bookingId, status: OfferStatus.OFFERED },
      { status: OfferStatus.CANCELLED, respondedAt: new Date() },
    );
    await this.bookings.update({ id: bookingId }, { dispatchState: state });
    await this.redis.client.zrem(DUE_KEY, bookingId);
  }

  // ── Expert side ────────────────────────────────────────

  async listOffers(expertUserId: string): Promise<OfferView[]> {
    const rows = await this.offers
      .createQueryBuilder('o')
      .innerJoinAndSelect('o.booking', 'b')
      .innerJoinAndSelect('b.service', 's')
      .where('o.expert_user_id = :expertUserId', { expertUserId })
      .andWhere('o.status = :status', { status: OfferStatus.OFFERED })
      .andWhere('o.expires_at > now()')
      .andWhere('b.status = :pending', { pending: BookingStatus.PENDING })
      .orderBy('o.expires_at', 'ASC')
      .getMany();

    return rows.map((o) => ({
      id: o.id,
      expiresAt: o.expiresAt,
      distanceKm: o.distanceKm === null ? null : Math.round(o.distanceKm * 10) / 10,
      booking: {
        id: o.booking.id,
        code: o.booking.code,
        service: { id: o.booking.service.id, name: o.booking.service.name },
        scheduledAt: o.booking.scheduledAt,
        durationMinutes: o.booking.durationMinutes,
        price: o.booking.price,
        area: o.booking.area,
        governorate: o.booking.governorate,
        notes: o.booking.notes,
      },
    }));
  }

  /** The first expert to accept gets the booking; everyone else's offer is withdrawn. Returns the booking id. */
  async accept(offerId: string, expertUserId: string): Promise<string> {
    return this.dataSource.transaction(async (manager) => {
      const offer = await manager.findOne(BookingOffer, { where: { id: offerId, expertUserId } });
      if (!offer) throw new NotFoundException('الطلب غير موجود');
      if (offer.status !== OfferStatus.OFFERED || offer.expiresAt.getTime() < Date.now()) {
        throw new ConflictException('انتهت مهلة هذا الطلب أو انلغى');
      }

      // Row lock: two experts accepting at the same moment are handled one after the other.
      const booking = await manager
        .createQueryBuilder(Booking, 'b')
        .setLock('pessimistic_write')
        .where('b.id = :id', { id: offer.bookingId })
        .getOne();
      if (
        !booking ||
        booking.status !== BookingStatus.PENDING ||
        booking.expertId !== null ||
        booking.dispatchState !== DispatchState.SEARCHING
      ) {
        throw new ConflictException('هذا الطلب انأخذ من خبيرة ثانية');
      }

      // Her balance may have dropped since the offer was sent.
      await this.wallet.assertCanTake(expertUserId, booking.price, manager);

      const end = new Date(booking.scheduledAt.getTime() + booking.durationMinutes * 60_000);
      if (await this.hasOverlap(manager, expertUserId, booking.scheduledAt, end)) {
        throw new ConflictException('عندج حجز بنفس الوقت');
      }

      const now = new Date();
      booking.expertId = expertUserId;
      booking.status = BookingStatus.CONFIRMED;
      booking.confirmedAt = now;
      booking.dispatchState = DispatchState.ASSIGNED;
      await manager.save(booking);

      offer.status = OfferStatus.ACCEPTED;
      offer.respondedAt = now;
      await manager.save(offer);

      await manager.update(
        BookingOffer,
        { bookingId: booking.id, status: OfferStatus.OFFERED },
        { status: OfferStatus.CANCELLED, respondedAt: now },
      );
      await this.redis.delByPrefix('stats:');
      await this.redis.client.zrem(DUE_KEY, booking.id);
      this.realtime.publishBooking(booking);
      return booking.id;
    });
  }

  async decline(offerId: string, expertUserId: string): Promise<void> {
    const offer = await this.offers.findOne({ where: { id: offerId, expertUserId } });
    if (!offer) throw new NotFoundException('الطلب غير موجود');
    if (offer.status !== OfferStatus.OFFERED) return;
    offer.status = OfferStatus.DECLINED;
    offer.respondedAt = new Date();
    await this.offers.save(offer);
    await this.advanceIfIdle(offer.bookingId);
  }

  // ── Background work ────────────────────────────────────

  /**
   * Runs every few seconds but costs one cheap Redis read while nothing is due.
   * Only bookings whose wave has actually expired touch the database.
   */
  async tick(): Promise<void> {
    try {
      const due = await this.redis.client.zrangebyscore(
        DUE_KEY,
        '-inf',
        Date.now(),
        'LIMIT',
        0,
        50,
      );
      for (const bookingId of due) {
        // ZREM returns 1 only for the instance that claims it, so no extra lock is needed.
        if ((await this.redis.client.zrem(DUE_KEY, bookingId)) !== 1) continue;
        await this.offers.update(
          { bookingId, status: OfferStatus.OFFERED },
          { status: OfferStatus.EXPIRED, respondedAt: new Date() },
        );
        try {
          await this.advance(bookingId);
        } catch (error) {
          this.logger.error(`advance ${bookingId} failed: ${(error as Error).message}`);
          await this.redis.client.zadd(DUE_KEY, Date.now() + 10_000, bookingId); // retry later
        }
      }
    } catch (error) {
      this.logger.error(`dispatch tick failed: ${(error as Error).message}`);
    }
  }

  private async advanceIfIdle(bookingId: string): Promise<void> {
    const open = await this.offers.count({ where: { bookingId, status: OfferStatus.OFFERED } });
    if (open === 0) await this.advance(bookingId);
  }

  /** Sends the next wave for one booking, or marks the search as exhausted. */
  private async advance(bookingId: string): Promise<void> {
    const lockKey = `lock:dispatch:${bookingId}`;
    if (!(await this.redis.client.set(lockKey, '1', 'EX', 10, 'NX'))) {
      await this.redis.client.zadd(DUE_KEY, Date.now() + 2000, bookingId); // busy: look again shortly
      return;
    }
    try {
      const booking = await this.bookings.findOne({ where: { id: bookingId } });
      if (
        !booking ||
        booking.dispatchState !== DispatchState.SEARCHING ||
        booking.status !== BookingStatus.PENDING
      ) {
        return;
      }
      if (booking.scheduledAt.getTime() <= Date.now()) {
        await this.finish(booking, DispatchState.EXHAUSTED);
        return;
      }

      const candidates = await this.findCandidates(booking);
      // Without a map point we cannot rank by distance: go straight to the whole-governorate ring.
      const hasPoint = booking.latitude !== null && booking.longitude !== null;
      const fromRing = hasPoint ? booking.dispatchRing : this.radii.length - 1;
      const wave = nextWave(candidates, this.radii, this.options.waveSize, fromRing);

      if (!wave) {
        await this.finish(booking, DispatchState.EXHAUSTED);
        return;
      }

      const expiresAt = new Date(Date.now() + this.options.offerTtlSeconds * 1000);
      await this.offers.insert(
        wave.picks.map((c) => ({
          bookingId: booking.id,
          expertUserId: c.userId,
          ring: wave.ring,
          distanceKm: c.distanceKm,
          expiresAt,
        })),
      );
      await this.bookings.update({ id: booking.id }, { dispatchRing: wave.ring });
      await this.redis.client.zadd(DUE_KEY, expiresAt.getTime(), booking.id);
      this.realtime.publishOffers(wave.picks.map((c) => c.userId));
      this.logger.log(
        `booking ${booking.code}: ${wave.picks.length} offer(s) in ring ${wave.ring + 1}/${this.radii.length}` +
          ` (${Number.isFinite(wave.radiusKm) ? `≤${wave.radiusKm} km` : 'whole governorate'})`,
      );
    } finally {
      await this.redis.del(lockKey);
    }
  }

  private async finish(booking: Booking, state: DispatchState): Promise<void> {
    await this.bookings.update({ id: booking.id }, { dispatchState: state });
    await this.redis.client.zrem(DUE_KEY, booking.id);
    if (state === DispatchState.EXHAUSTED) {
      this.logger.warn(
        `booking ${booking.code}: no expert left to ask — waiting for admin assignment`,
      );
      this.notifications.toAdmins(
        'booking_unassigned',
        'حجز بدون خبيرة',
        `ما لگينا خبيرة متاحة للحجز ${booking.code}، يحتاج تعيين يدوي`,
        { bookingId: booking.id },
      );
    }
  }

  /**
   * Experts who could take the booking: approved, switched to "available", same governorate,
   * offer this service, free at that time, and not asked about this booking yet.
   */
  private async findCandidates(booking: Booking): Promise<Candidate[]> {
    if (!booking.governorate) return [];
    const end = new Date(booking.scheduledAt.getTime() + booking.durationMinutes * 60_000);

    const rows = await this.profiles
      .createQueryBuilder('p')
      .innerJoinAndSelect('p.user', 'u')
      .where('p.status = :approved', { approved: ExpertStatus.APPROVED })
      .andWhere('p.is_available = true')
      // The wallet must cover a share (20%) of the service price, otherwise no request is sent.
      .andWhere('p.wallet_balance >= :requiredBalance', {
        requiredBalance: this.wallet.required(booking.price),
      })
      .andWhere('u.governorate = :governorate', { governorate: booking.governorate })
      .andWhere(
        'EXISTS (SELECT 1 FROM expert_services es WHERE es.expert_profile_id = p.id AND es.service_id = :serviceId)',
        {
          serviceId: booking.serviceId,
        },
      )
      .andWhere(
        'NOT EXISTS (SELECT 1 FROM booking_offers o WHERE o.booking_id = :bookingId AND o.expert_user_id = p.user_id)',
        {
          bookingId: booking.id,
        },
      )
      .andWhere(
        `NOT EXISTS (SELECT 1 FROM bookings x WHERE x.expert_id = p.user_id AND x.status IN (:...active)
           AND x.scheduled_at < :end AND x.scheduled_at + (x.duration_minutes * INTERVAL '1 minute') > :start)`,
        { active: ACTIVE_STATUSES, start: booking.scheduledAt, end },
      )
      .getMany();

    return rows.map((p) => ({
      userId: p.userId,
      ratingAverage: p.ratingAverage,
      distanceKm:
        booking.latitude !== null &&
        booking.longitude !== null &&
        p.user.latitude !== null &&
        p.user.longitude !== null
          ? haversineKm(booking.latitude, booking.longitude, p.user.latitude, p.user.longitude)
          : null,
    }));
  }

  private async hasOverlap(
    manager: EntityManager,
    expertUserId: string,
    start: Date,
    end: Date,
  ): Promise<boolean> {
    const count = await manager
      .createQueryBuilder(Booking, 'b')
      .where('b.expert_id = :expertUserId', { expertUserId })
      .andWhere('b.status IN (:...statuses)', { statuses: ACTIVE_STATUSES })
      .andWhere('b.scheduled_at < :end', { end })
      .andWhere("b.scheduled_at + (b.duration_minutes * INTERVAL '1 minute') > :start", { start })
      .getCount();
    return count > 0;
  }
}
