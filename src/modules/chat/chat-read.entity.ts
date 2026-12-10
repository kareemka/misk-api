import { Column, Entity, Index } from 'typeorm';

import { BaseEntity } from '../../common/entities/base.entity';

/** When a person last opened the chat of a booking (anything newer from the other side is unread). */
@Entity('booking_chat_reads')
@Index(['bookingId', 'userId'], { unique: true })
export class ChatRead extends BaseEntity {
  @Column({ type: 'uuid' })
  bookingId!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'timestamptz' })
  lastReadAt!: Date;
}
