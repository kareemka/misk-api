import { Injectable, Logger } from '@nestjs/common';

import { BookingStatus } from '../../common/enums';
import { NotificationCentreService } from './notification-centre.service';
import { customerMessage, expertMessage, offerMessage, PushMessage } from './notification-messages';
import { PushService } from './push.service';

/** Decides who is told what. Every message is kept in the notification centre and pushed to phones. */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly push: PushService,
    private readonly centre: NotificationCentreService,
  ) {}

  /** Stores the line (bell list) and sends the push. Fire-and-forget by design. */
  private deliver(userIds: string[], type: string, message: PushMessage | null, withPush = true): void {
    if (!message || userIds.length === 0) return;
    void this.centre
      .add(userIds, type, message)
      .catch((error: Error) => this.logger.warn(`notification not stored: ${error.message}`));
    if (withPush) this.push.notifyUsers(userIds, message);
  }

  bookingChanged(booking: {
    id: string;
    customerId: string;
    expertId: string | null;
    status: BookingStatus;
    cancelReason?: string | null;
  }): void {
    this.deliver([booking.customerId], 'booking', customerMessage(booking));
    if (booking.expertId) this.deliver([booking.expertId], 'booking', expertMessage(booking));
  }

  offersCreated(expertUserIds: string[]): void {
    this.deliver(expertUserIds, 'offer', offerMessage());
  }

  /** A chat message for the other person of a booking (the app opens the chat when tapped). Chat keeps its own unread marks. */
  chatMessage(recipientId: string, senderName: string, body: string, bookingId: string): void {
    this.push.notifyUsers([recipientId], {
      title: senderName,
      body: body.length > 120 ? `${body.slice(0, 117)}…` : body,
      data: { type: 'chat', bookingId },
    });
  }

  /** Her application was reviewed, or her wallet changed. */
  toUser(userId: string, type: string, title: string, body: string, data: Record<string, string> = {}): void {
    this.deliver([userId], type, { title, body, data: { type, ...data } });
  }

  /** Something the dashboard staff should see (new booking, expert application…). No phone push. */
  toAdmins(type: string, title: string, body: string, data: Record<string, string> = {}): void {
    void this.centre
      .adminIds()
      .then((ids) => this.deliver(ids, type, { title, body, data: { type, ...data } }, false))
      .catch((error: Error) => this.logger.warn(`admin notification failed: ${error.message}`));
  }
}
