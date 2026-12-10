import { Injectable } from '@nestjs/common';
import { ThrottlerStorage } from '@nestjs/throttler';

import { RedisService } from '../redis/redis.service';

interface ThrottlerStorageRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

/**
 * Rate-limit counters in Redis, so limits hold across every API instance
 * and survive restarts (the default storage is per-process memory).
 */
@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  constructor(private readonly redis: RedisService) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const hitsKey = `throttle:${throttlerName}:${key}`;
    const blockKey = `${hitsKey}:blocked`;
    const client = this.redis.client;

    const blockedFor = await client.pttl(blockKey);
    if (blockedFor > 0) {
      return {
        totalHits: limit + 1,
        timeToExpire: Math.ceil(blockedFor / 1000),
        isBlocked: true,
        timeToBlockExpire: Math.ceil(blockedFor / 1000),
      };
    }

    const [[, hits], [, pttl]] = (await client.multi().incr(hitsKey).pttl(hitsKey).exec()) as [
      [null, number],
      [null, number],
    ];

    let expiresIn = pttl;
    if (pttl < 0) {
      await client.pexpire(hitsKey, ttl);
      expiresIn = ttl;
    }

    if (hits > limit) {
      await client.set(blockKey, '1', 'PX', blockDuration || ttl);
      return {
        totalHits: hits,
        timeToExpire: Math.ceil(expiresIn / 1000),
        isBlocked: true,
        timeToBlockExpire: Math.ceil((blockDuration || ttl) / 1000),
      };
    }

    return {
      totalHits: hits,
      timeToExpire: Math.ceil(expiresIn / 1000),
      isBlocked: false,
      timeToBlockExpire: 0,
    };
  }
}
