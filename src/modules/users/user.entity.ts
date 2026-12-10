import { Exclude } from 'class-transformer';
import { Column, Entity, Index, OneToOne } from 'typeorm';

import { BaseEntity } from '../../common/entities/base.entity';
import { UserRole, UserStatus } from '../../common/enums';
import { ExpertProfile } from '../experts/expert-profile.entity';

@Entity('users')
export class User extends BaseEntity {
  /** E.164, e.g. +9647701234567 */
  @Index({ unique: true })
  @Column({ length: 20 })
  phone!: string;

  @Column({ length: 120 })
  fullName!: string;

  @Column({ type: 'enum', enum: UserRole, default: UserRole.CUSTOMER })
  role!: UserRole;

  @Column({ type: 'enum', enum: UserStatus, default: UserStatus.ACTIVE })
  status!: UserStatus;

  @Column({ length: 60, default: 'بغداد' })
  city!: string;

  @Column({ type: 'varchar', length: 40, nullable: true })
  governorate!: string | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  area!: string | null;

  @Column({ type: 'text', nullable: true })
  address!: string | null;

  /** Home location picked on the map (WGS84). */
  @Column({ type: 'double precision', nullable: true })
  latitude!: number | null;

  @Column({ type: 'double precision', nullable: true })
  longitude!: number | null;

  @Column({ type: 'date', nullable: true })
  birthDate!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  avatarUrl!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastLoginAt!: Date | null;

  /**
   * Bumped to invalidate every token of this user at once
   * (logout everywhere, account blocked). Never sent to clients.
   */
  @Exclude()
  @Column({ type: 'int', default: 0 })
  tokenVersion!: number;

  @OneToOne(() => ExpertProfile, (profile) => profile.user)
  expertProfile?: ExpertProfile | null;
}
