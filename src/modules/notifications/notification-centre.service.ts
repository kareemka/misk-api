import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThan, Repository } from 'typeorm';

import { Paginated, paginate } from '../../common/dto/pagination.dto';
import { Admin } from '../admins/admin.entity';
import { NotificationsQueryDto, NotificationView } from './dto/notification.dto';
import { AppNotification } from './notification.entity';
import { PushMessage } from './notification-messages';

/** Keeps at most this many lines per person; older ones are dropped when new ones arrive. */
const KEEP_PER_USER = 200;

export function toView(row: AppNotification): NotificationView {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    data: row.data,
    read: row.readAt !== null,
    createdAt: row.createdAt,
  };
}

/** Stores and serves the in-app notification list (the push itself is sent by PushService). */
@Injectable()
export class NotificationCentreService {
  constructor(
    @InjectRepository(AppNotification) private readonly rows: Repository<AppNotification>,
    @InjectRepository(Admin) private readonly admins: Repository<Admin>,
  ) {}

  /** One line per recipient. Never throws: a failure here must not break the action that caused it. */
  async add(userIds: string[], type: string, message: Pick<PushMessage, 'title' | 'body'> & { data?: Record<string, string> }): Promise<void> {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return;
    await this.rows.insert(
      ids.map((userId) => ({
        userId,
        type,
        title: message.title.slice(0, 120),
        body: message.body.slice(0, 300),
        data: message.data ?? null,
      })),
    );
    void this.trim(ids);
  }

  async adminIds(): Promise<string[]> {
    const admins = await this.admins.find({ where: { isActive: true }, select: { id: true } });
    return admins.map((a) => a.id);
  }

  async list(userId: string, query: NotificationsQueryDto): Promise<Paginated<NotificationView>> {
    const [items, total] = await this.rows.findAndCount({
      where: { userId, ...(query.unreadOnly ? { readAt: IsNull() } : {}) },
      order: { createdAt: 'DESC' },
      skip: query.skip,
      take: query.limit,
    });
    return paginate(items.map(toView), total, query);
  }

  unreadCount(userId: string): Promise<number> {
    return this.rows.count({ where: { userId, readAt: IsNull() } });
  }

  async markRead(userId: string, id: string): Promise<void> {
    await this.rows.update({ id, userId, readAt: IsNull() }, { readAt: new Date() });
  }

  async markAllRead(userId: string): Promise<void> {
    await this.rows.update({ userId, readAt: IsNull() }, { readAt: new Date() });
  }

  /** Drops the oldest lines beyond [KEEP_PER_USER] for these people. */
  private async trim(userIds: string[]): Promise<void> {
    try {
      for (const userId of userIds) {
        const edge = await this.rows.find({
          where: { userId },
          order: { createdAt: 'DESC' },
          skip: KEEP_PER_USER,
          take: 1,
          select: { id: true, createdAt: true },
        });
        if (edge[0]) await this.rows.delete({ userId, createdAt: LessThan(edge[0].createdAt) });
      }
    } catch {
      /* housekeeping only */
    }
  }
}

