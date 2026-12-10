import { Column, Entity, Index } from 'typeorm';

import { BaseEntity } from '../../common/entities/base.entity';

/** One line of a person's notification centre (customer, expert or admin). */
@Entity('notifications')
@Index(['userId', 'createdAt'])
export class AppNotification extends BaseEntity {
  /** The recipient: a user id, or an admin id for dashboard notifications. */
  @Column('uuid')
  userId!: string;

  /** booking | offer | expert_application | booking_new | booking_unassigned | wallet | system */
  @Column({ type: 'varchar', length: 30 })
  type!: string;

  @Column({ type: 'varchar', length: 120 })
  title!: string;

  @Column({ type: 'varchar', length: 300 })
  body!: string;

  /** Ids the app needs to open the right screen (bookingId, expertProfileId…). */
  @Column({ type: 'jsonb', nullable: true })
  data!: Record<string, string> | null;

  @Column({ type: 'timestamptz', nullable: true })
  readAt!: Date | null;
}
