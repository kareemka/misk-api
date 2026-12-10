import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from '../../common/entities/base.entity';
import { ServiceCategory } from './service-category.entity';

@Entity('services')
export class Service extends BaseEntity {
  @Index()
  @Column('uuid')
  categoryId!: string;

  @ManyToOne(() => ServiceCategory, (category) => category.services, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'category_id' })
  category!: ServiceCategory;

  @Column({ length: 120 })
  name!: string;

  @Column({ type: 'text', default: '' })
  description!: string;

  /** Price in Iraqi dinars. */
  @Column({ type: 'int' })
  price!: number;

  @Column({ type: 'smallint', default: 60 })
  durationMinutes!: number;

  @Column({ default: true })
  isActive!: boolean;
}
