import { Column, Entity, Index } from 'typeorm';

import { BaseEntity } from '../../common/entities/base.entity';

/** A service a customer saved (one row per pair). */
@Entity('favorite_services')
@Index(['userId', 'serviceId'], { unique: true })
export class FavoriteService extends BaseEntity {
  @Index()
  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'uuid' })
  serviceId!: string;
}
