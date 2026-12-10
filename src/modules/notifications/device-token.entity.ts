import { Column, Entity, Index } from 'typeorm';

import { BaseEntity } from '../../common/entities/base.entity';

/** One phone/tablet that can receive push notifications for a user. */
@Entity('device_tokens')
export class DeviceToken extends BaseEntity {
  @Index()
  @Column('uuid')
  userId!: string;

  @Index({ unique: true })
  @Column({ length: 400 })
  token!: string;

  @Column({ type: 'varchar', length: 10 })
  platform!: string;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  lastSeenAt!: Date;
}
