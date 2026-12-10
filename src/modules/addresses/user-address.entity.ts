import { Column, Entity, Index } from 'typeorm';

import { BaseEntity } from '../../common/entities/base.entity';

/** A place the customer saved (home, work…), picked on the map. */
@Entity('user_addresses')
export class UserAddress extends BaseEntity {
  @Index()
  @Column({ type: 'uuid' })
  userId!: string;

  /** "البيت"، "الشغل"… */
  @Column({ length: 40 })
  label!: string;

  @Column({ length: 40 })
  governorate!: string;

  @Column({ length: 80 })
  area!: string;

  @Column({ type: 'text' })
  address!: string;

  @Column({ type: 'double precision' })
  latitude!: number;

  @Column({ type: 'double precision' })
  longitude!: number;

  @Column({ default: false })
  isDefault!: boolean;
}
