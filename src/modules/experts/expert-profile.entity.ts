import { Column, Entity, Index, JoinColumn, JoinTable, ManyToMany, OneToOne } from 'typeorm';

import { BaseEntity } from '../../common/entities/base.entity';
import { ExpertStatus } from '../../common/enums';
import { Service } from '../catalog/service.entity';
import { User } from '../users/user.entity';

const decimal = {
  to: (value: number) => value,
  from: (value: string | null) => (value === null ? 0 : Number(value)),
};

@Entity('expert_profiles')
export class ExpertProfile extends BaseEntity {
  @Index({ unique: true })
  @Column('uuid')
  userId!: string;

  @OneToOne(() => User, (user) => user.expertProfile, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @Column({ type: 'text', default: '' })
  bio!: string;

  @Column({ type: 'smallint', default: 0 })
  yearsOfExperience!: number;

  /** Districts the expert agrees to travel to. */
  @Column({ type: 'text', array: true, default: '{}' })
  serviceAreas!: string[];

  @Column({ type: 'varchar', length: 60, nullable: true })
  instagramHandle!: string | null;

  @Column({ default: true })
  hasOwnTools!: boolean;

  @Column({ type: 'varchar', length: 30, nullable: true, select: false })
  nationalIdNumber!: string | null;

  /** Photos of previous work (URLs). */
  @Column({ type: 'text', array: true, default: '{}' })
  portfolioUrls!: string[];

  @Index()
  @Column({ type: 'enum', enum: ExpertStatus, default: ExpertStatus.PENDING })
  status!: ExpertStatus;

  @Column({ type: 'text', nullable: true })
  rejectionReason!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  approvedAt!: Date | null;

  /** Expert toggles this from the app when she can accept new bookings. */
  @Column({ default: false })
  isAvailable!: boolean;

  @Column({ type: 'decimal', precision: 3, scale: 2, default: 0, transformer: decimal })
  ratingAverage!: number;

  @Column({ type: 'int', default: 0 })
  ratingCount!: number;

  @Column({ type: 'int', default: 0 })
  completedBookings!: number;

  /** Prepaid balance in IQD. It must cover a share of a service's price to receive its requests. */
  @Column({ type: 'int', default: 0 })
  walletBalance!: number;

  @ManyToMany(() => Service, { eager: false })
  @JoinTable({
    name: 'expert_services',
    joinColumn: { name: 'expert_profile_id', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'service_id', referencedColumnName: 'id' },
  })
  services!: Service[];
}
