import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Repository } from 'typeorm';

import { AuthUser } from '../../common/decorators/auth.decorators';
import { BookingStatus } from '../../common/enums';
import { Booking } from '../bookings/booking.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeService } from '../realtime/realtime.service';
import { BookingMessage } from './booking-message.entity';
import { ChatRead } from './chat-read.entity';
import { ChatMessageView, ChatView } from './dto/chat.dto';

/** The chat lives only while the visit is being arranged or carried out. */
export const CHAT_OPEN_STATUSES = [
  BookingStatus.CONFIRMED,
  BookingStatus.ON_THE_WAY,
  BookingStatus.ARRIVED,
  BookingStatus.IN_PROGRESS,
];

export const HISTORY_LIMIT = 100;
export const MAX_PER_BOOKING = 500;
export const BURST_LIMIT = 20; // messages per minute per sender

@Injectable()
export class ChatService {
  constructor(
    @InjectRepository(BookingMessage) private readonly messages: Repository<BookingMessage>,
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    @InjectRepository(ChatRead) private readonly reads: Repository<ChatRead>,
    private readonly realtime: RealtimeService,
    private readonly notifications: NotificationsService,
  ) {}

  static isOpen(booking: Pick<Booking, 'status' | 'expertId'>): boolean {
    return !!booking.expertId && CHAT_OPEN_STATUSES.includes(booking.status);
  }

  /** The booking, only if this user is its customer or its expert. */
  private async participantBooking(user: AuthUser, bookingId: string): Promise<Booking> {
    const booking = await this.bookings.findOne({
      where: { id: bookingId },
      relations: { customer: true, expert: true },
    });
    if (!booking || (booking.customerId !== user.sub && booking.expertId !== user.sub)) {
      throw new NotFoundException('الحجز غير موجود');
    }
    return booking;
  }

  async list(user: AuthUser, bookingId: string): Promise<ChatView> {
    const booking = await this.participantBooking(user, bookingId);
    if (!ChatService.isOpen(booking)) return { open: false, messages: [] };
    const rows = await this.messages.find({
      where: { bookingId },
      order: { createdAt: 'DESC' },
      take: HISTORY_LIMIT,
    });
    await this.touchRead(user.sub, bookingId);
    return { open: true, messages: rows.reverse().map(toView) };
  }

  /** The person has seen everything up to now. */
  async markRead(user: AuthUser, bookingId: string): Promise<void> {
    await this.participantBooking(user, bookingId);
    await this.touchRead(user.sub, bookingId);
  }

  private async touchRead(userId: string, bookingId: string): Promise<void> {
    await this.reads
      .createQueryBuilder()
      .insert()
      .values({ bookingId, userId, lastReadAt: new Date() })
      .orUpdate(['last_read_at', 'updated_at'], ['booking_id', 'user_id'])
      .execute();
  }

  /** Unread messages per booking, for this person's active bookings only (zero counts are left out). */
  async unread(user: AuthUser): Promise<Record<string, number>> {
    const rows = await this.messages
      .createQueryBuilder('m')
      .innerJoin(Booking, 'b', 'b.id = m.bookingId')
      .leftJoin(ChatRead, 'r', 'r.bookingId = m.bookingId AND r.userId = :uid', { uid: user.sub })
      .select('m.bookingId', 'bookingId')
      .addSelect('COUNT(*)', 'count')
      .where('(b.customerId = :uid OR b.expertId = :uid)', { uid: user.sub })
      .andWhere('b.status IN (:...open)', { open: CHAT_OPEN_STATUSES })
      .andWhere('m.senderId <> :uid', { uid: user.sub })
      .andWhere('(r.lastReadAt IS NULL OR m.createdAt > r.lastReadAt)')
      .groupBy('m.bookingId')
      .getRawMany<{ bookingId: string; count: string }>();
    return Object.fromEntries(rows.map((r) => [r.bookingId, Number(r.count)]));
  }

  async send(user: AuthUser, bookingId: string, rawBody: string): Promise<ChatMessageView> {
    const booking = await this.participantBooking(user, bookingId);
    if (!ChatService.isOpen(booking)) throw new ForbiddenException('المحادثة مغلقة');
    const body = rawBody.trim();
    if (!body) throw new ForbiddenException('الرسالة فارغة');

    const recent = await this.messages.count({
      where: { bookingId, senderId: user.sub, createdAt: MoreThan(new Date(Date.now() - 60_000)) },
    });
    if (recent >= BURST_LIMIT) throw new ForbiddenException('رسائل كثيرة بوقت قصير، انتظري شوي');
    if ((await this.messages.count({ where: { bookingId } })) >= MAX_PER_BOOKING) {
      throw new ForbiddenException('وصلت المحادثة للحد الأقصى من الرسائل');
    }

    const saved = await this.messages.save(this.messages.create({ bookingId, senderId: user.sub, body }));
    const view = toView(saved);
    await this.touchRead(user.sub, bookingId); // what I write, I have seen

    const toCustomer = user.sub === booking.expertId;
    const recipientId = toCustomer ? booking.customerId : booking.expertId!;
    const senderName = (toCustomer ? booking.expert?.fullName : booking.customer?.fullName) ?? 'مسك';
    this.realtime.publishChat([booking.customerId, booking.expertId!], view);
    this.notifications.chatMessage(recipientId, senderName, body, bookingId);
    return view;
  }
}

function toView(m: BookingMessage): ChatMessageView {
  return { id: m.id, bookingId: m.bookingId, senderId: m.senderId, body: m.body, createdAt: m.createdAt };
}
