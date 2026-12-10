import { Column, Entity, Index } from 'typeorm';

import { BaseEntity } from '../../common/entities/base.entity';

/** Who sees a question in the app. */
export enum FaqAudience {
  ALL = 'all',
  CUSTOMER = 'customer',
  EXPERT = 'expert',
}

/** A frequently asked question shown in the app's help centre. */
@Entity('faqs')
export class Faq extends BaseEntity {
  @Column({ length: 200 })
  question!: string;

  @Column({ type: 'text' })
  answer!: string;

  /** Free grouping label, e.g. "الحجز", "الدفع". */
  @Column({ type: 'varchar', length: 60, nullable: true })
  category!: string | null;

  /** Smaller shows first. */
  @Index()
  @Column({ type: 'int', default: 0 })
  sortOrder!: number;

  @Index()
  @Column({ type: 'enum', enum: FaqAudience, default: FaqAudience.ALL })
  audience!: FaqAudience;

  /** Hidden questions stay in the dashboard but not in the app. */
  @Index()
  @Column({ default: true })
  isActive!: boolean;
}
