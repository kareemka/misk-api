import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

import { AppConfig } from '../config/configuration';

/**
 * Thin wrapper around ioredis with the helpers the app actually needs
 * (JSON cache, counters, key deletion by prefix).
 */
@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  readonly client: Redis;

  constructor(config: ConfigService<AppConfig, true>) {
    const { host, port, password, db } = config.get('redis', { infer: true });
    this.client = new Redis({ host, port, password, db, keyPrefix: 'misk:', lazyConnect: false });
    // Log the outage once (not on every retry), then once more when it recovers.
    let down = false;
    this.client.on('error', (err: NodeJS.ErrnoException) => {
      if (down) return;
      down = true;
      const reason =
        err.code === 'ECONNREFUSED'
          ? `Redis مو شغال على ${host}:${port}. شغّليه: brew services start redis`
          : `${err.code ?? ''} ${err.message}`.trim();
      this.logger.error(reason);
    });
    this.client.on('ready', () => {
      if (down) this.logger.log('Redis رجع يشتغل ✓');
      down = false;
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit();
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (ttlSeconds) await this.client.set(key, value, 'EX', ttlSeconds);
    else await this.client.set(key, value);
  }

  async del(...keys: string[]): Promise<void> {
    if (keys.length) await this.client.del(...keys);
  }

  async ttl(key: string): Promise<number> {
    return this.client.ttl(key);
  }

  async incr(key: string, ttlSeconds?: number): Promise<number> {
    const value = await this.client.incr(key);
    if (ttlSeconds && value === 1) await this.client.expire(key, ttlSeconds);
    return value;
  }

  async getJson<T>(key: string): Promise<T | null> {
    const raw = await this.client.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  }

  async setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    await this.client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
  }

  /** Returns the cached value, or computes, caches and returns it. */
  async remember<T>(key: string, ttlSeconds: number, factory: () => Promise<T>): Promise<T> {
    const cached = await this.getJson<T>(key);
    if (cached !== null) return cached;
    const fresh = await factory();
    await this.setJson(key, fresh, ttlSeconds);
    return fresh;
  }

  /** Deletes every key that starts with `prefix` (keyPrefix-aware, uses SCAN). */
  async delByPrefix(prefix: string): Promise<void> {
    const fullPrefix = `${this.client.options.keyPrefix ?? ''}${prefix}`;
    let cursor = '0';
    do {
      const [next, keys] = await this.client.scan(cursor, 'MATCH', `${fullPrefix}*`, 'COUNT', 100);
      cursor = next;
      if (keys.length) {
        // SCAN returns full keys; strip the prefix because DEL re-applies it.
        await this.client.del(
          ...keys.map((k) => k.slice((this.client.options.keyPrefix ?? '').length)),
        );
      }
    } while (cursor !== '0');
  }

  async ping(): Promise<boolean> {
    return (await this.client.ping()) === 'PONG';
  }
}
