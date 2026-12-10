import { Column, Entity, Index, OneToMany } from 'typeorm';

import { BaseEntity } from '../../common/entities/base.entity';
import { Service } from './service.entity';

@Entity('service_categories')
export class ServiceCategory extends BaseEntity {
  @Column({ length: 80 })
  name!: string;

  @Index({ unique: true })
  @Column({ length: 80 })
  slug!: string;

  /** Material icon name used by the mobile app. */
  @Column({ length: 60, default: 'auto_awesome' })
  icon!: string;

  @Column({ type: 'smallint', default: 0 })
  sortOrder!: number;

  @Column({ default: true })
  isActive!: boolean;

  @OneToMany(() => Service, (service) => service.category)
  services!: Service[];
}
