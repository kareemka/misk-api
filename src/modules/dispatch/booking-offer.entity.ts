import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from '../../common/entities/base.entity';
import { OfferStatus } from '../../common/enums';
import { Booking } from '../bookings/booking.entity';

/** One request sent to one expert. At most one row per (booking, expert). */
@Entity('booking_offers')
@Index(['bookingId', 'expertUserId'], { unique: true })
@Index(['status', 'expiresAt'])
export class BookingOffer extends BaseEntity {
  @Column('uuid')
  bookingId!: string;

  @ManyToOne(() => Booking, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'booking_id' })
  booking!: Booking;

  @Index()
  @Column('uuid')
  expertUserId!: string;

  @Column({ type: 'varchar', length: 12, default: OfferStatus.OFFERED })
  status!: OfferStatus;

  @Column({ type: 'smallint' })
  ring!: number;

  @Column({ type: 'double precision', nullable: true })
  distanceKm!: number | null;

  @Column({ type: 'timestamptz' })
  expiresAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  respondedAt!: Date | null;
}
