import { Column, Entity, PrimaryColumn } from 'typeorm';

/** Small key/value settings the admin controls (support contacts, working hours…). */
@Entity('app_settings')
export class AppSetting {
  @PrimaryColumn({ length: 60 })
  key!: string;

  @Column({ type: 'text', default: '' })
  value!: string;
}
