import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { UserStatus } from '../common/enums';
import { Admin } from '../modules/admins/admin.entity';
import { User } from '../modules/users/user.entity';
import { RedisService } from '../redis/redis.service';

export interface SessionState {
  tokenVersion: number;
  blocked: boolean;
}

const STATE_TTL_SECONDS = 10 * 60;

/**
 * Server-side view of a user's sessions.
 *
 * Every access/refresh token carries the user's `tokenVersion`. Bumping the
 * version (logout everywhere, account blocked) instantly invalidates every
 * token already issued — even unexpired access tokens. The state is cached in
 * Redis so the check costs one GET per request.
 */
@Injectable()
export class SessionService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Admin) private readonly admins: Repository<Admin>,
    private readonly redis: RedisService,
  ) {}

  async getState(userId: string): Promise<SessionState | null> {
    const key = this.stateKey(userId);
    const cached = await this.redis.getJson<SessionState>(key);
    if (cached) return cached;

    const user = await this.users.findOne({
      where: { id: userId },
      select: { id: true, tokenVersion: true, status: true },
    });
    const state: SessionState | null = user
      ? { tokenVersion: user.tokenVersion, blocked: user.status === UserStatus.BLOCKED }
      : await this.adminState(userId);
    if (!state) return null;
    await this.redis.setJson(key, state, STATE_TTL_SECONDS);
    return state;
  }

  private async adminState(id: string): Promise<SessionState | null> {
    const admin = await this.admins.findOne({
      where: { id },
      select: { id: true, tokenVersion: true, isActive: true },
    });
    return admin ? { tokenVersion: admin.tokenVersion, blocked: !admin.isActive } : null;
  }

  /** Is a token with this version still acceptable for this user? */
  async isValid(userId: string, tokenVersion: number): Promise<boolean> {
    const state = await this.getState(userId);
    return !!state && !state.blocked && state.tokenVersion === tokenVersion;
  }

  /** Invalidates every access and refresh token of the user. */
  async revokeAll(userId: string): Promise<void> {
    // The id belongs to exactly one of the two tables.
    await this.users.increment({ id: userId }, 'tokenVersion', 1);
    await this.admins.increment({ id: userId }, 'tokenVersion', 1);
    await this.redis.del(this.stateKey(userId));
    await this.redis.delByPrefix(`auth:refresh:${userId}:`);
  }

  /** Call after changing a user's status so the guard sees it immediately. */
  async forget(userId: string): Promise<void> {
    await this.redis.del(this.stateKey(userId));
  }

  private stateKey(userId: string): string {
    return `auth:state:${userId}`;
  }
}
