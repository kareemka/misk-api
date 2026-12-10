import { Exclude } from 'class-transformer';
import { Column, Entity, Index } from 'typeorm';

import { BaseEntity } from '../../common/entities/base.entity';

/** Dashboard staff. Signs in with phone + password (no SMS/WhatsApp code). */
@Entity('admins')
export class Admin extends BaseEntity {
  /** E.164, e.g. +9647701234567 */
  @Index({ unique: true })
  @Column({ length: 20 })
  phone!: string;

  @Column({ length: 120 })
  fullName!: string;

  @Exclude()
  @Column({ length: 200 })
  passwordHash!: string;

  /** false = account disabled; every token stops working at once. */
  @Column({ default: true })
  isActive!: boolean;

  /** Bumped to revoke all of this admin's sessions. */
  @Exclude()
  @Column({ type: 'int', default: 0 })
  tokenVersion!: number;

  @Column({ type: 'timestamptz', nullable: true })
  lastLoginAt!: Date | null;
}
