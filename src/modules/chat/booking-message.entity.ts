import { Column, Entity, Index } from 'typeorm';

import { BaseEntity } from '../../common/entities/base.entity';

/** One chat message between the customer and the expert of a booking. */
@Entity('booking_messages')
@Index(['bookingId', 'createdAt'])
export class BookingMessage extends BaseEntity {
  @Column({ type: 'uuid' })
  bookingId!: string;

  @Column({ type: 'uuid' })
  senderId!: string;

  @Column({ type: 'varchar', length: 1000 })
  body!: string;
}
