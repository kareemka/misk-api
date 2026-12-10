import { Column, Entity } from 'typeorm';

import { BaseEntity } from '../../common/entities/base.entity';

/** Pages the apps show as text; the admin edits them from the dashboard. */
export const PAGE_KEYS = ['about', 'terms', 'privacy'] as const;
export type PageKey = (typeof PAGE_KEYS)[number];

@Entity('site_pages')
export class SitePage extends BaseEntity {
  @Column({ type: 'varchar', length: 30, unique: true })
  key!: PageKey;

  @Column({ length: 120 })
  title!: string;

  /** Plain text; blank lines separate paragraphs. */
  @Column({ type: 'text' })
  body!: string;
}
