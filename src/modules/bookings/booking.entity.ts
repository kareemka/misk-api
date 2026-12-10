import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from '../../common/entities/base.entity';
import { BookingStatus, DispatchState } from '../../common/enums';
import { Service } from '../catalog/service.entity';
import { User } from '../users/user.entity';

@Entity('bookings')
@Index(['expertId', 'scheduledAt'])
export class Booking extends BaseEntity {
  /** Human friendly reference shown in the apps, e.g. MK-20418. */
  @Index({ unique: true })
  @Column({ length: 20 })
  code!: string;

  @Index()
  @Column('uuid')
  customerId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'customer_id' })
  customer!: User;

  @Column({ type: 'uuid', nullable: true })
  expertId!: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'expert_id' })
  expert!: User | null;

  @Column('uuid')
  serviceId!: string;

  @ManyToOne(() => Service, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'service_id' })
  service!: Service;

  @Column({ type: 'timestamptz' })
  scheduledAt!: Date;

  @Column({ type: 'smallint' })
  durationMinutes!: number;

  /** Price snapshot (IQD) at booking time. */
  @Column({ type: 'int' })
  price!: number;

  @Column({ length: 80 })
  area!: string;

  @Column({ type: 'text' })
  address!: string;

  /** Where the service happens; the automatic search only looks inside this governorate. */
  @Column({ type: 'varchar', length: 40, nullable: true })
  governorate!: string | null;

  @Column({ type: 'double precision', nullable: true })
  latitude!: number | null;

  @Column({ type: 'double precision', nullable: true })
  longitude!: number | null;

  @Index()
  @Column({ type: 'varchar', length: 12, default: DispatchState.NONE })
  dispatchState!: DispatchState;

  /** Index of the search ring the last wave of offers came from. */
  @Column({ type: 'smallint', default: 0 })
  dispatchRing!: number;

  @Column({ type: 'text', nullable: true })
  notes!: string | null;

  @Index()
  @Column({ type: 'enum', enum: BookingStatus, default: BookingStatus.PENDING })
  status!: BookingStatus;

  @Column({ type: 'text', nullable: true })
  cancelReason!: string | null;

  @Column({ type: 'smallint', nullable: true })
  rating!: number | null;

  @Column({ type: 'text', nullable: true })
  review!: string | null;

  @Column({ type: 'text', array: true, default: '{}' })
  ratingTags!: string[];

  // Stage timestamps (shown as the tracking timeline).
  @Column({ type: 'timestamptz', nullable: true })
  confirmedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  onTheWayAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  arrivedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  startedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  completedAt!: Date | null;
}
