/**
 * Clears the rate-limit counters and OTP cooldowns (development helper):
 *   npm run limits:reset
 * Sessions, refresh tokens and cached data are left untouched.
 */
import 'dotenv/config';
import Redis from 'ioredis';

const PREFIX = 'misk:';
const PATTERNS = ['throttle:*', 'auth:otp:*'];

async function main(): Promise<void> {
  const redis = new Redis({
    host: process.env.REDIS_HOST ?? 'localhost',
    port: Number(process.env.REDIS_PORT ?? 6379),
    password: process.env.REDIS_PASSWORD || undefined,
    db: Number(process.env.REDIS_DB ?? 0),
    maxRetriesPerRequest: 1,
    retryStrategy: () => null,
    lazyConnect: true,
  });
  redis.on('error', () => undefined);

  try {
    await redis.connect();
  } catch {
    console.error('❌ تعذر الاتصال بـ Redis. شغّليه أولاً:  brew services start redis');
    process.exit(1);
  }

  let removed = 0;
  for (const pattern of PATTERNS) {
    let cursor = '0';
    do {
      const [next, keys] = await redis.scan(cursor, 'MATCH', `${PREFIX}${pattern}`, 'COUNT', 200);
      cursor = next;
      if (keys.length > 0) removed += await redis.del(...keys);
    } while (cursor !== '0');
  }
  console.log(`✅ تم تصفير حدود الطلبات والرموز (${removed} مفتاح)`);
  await redis.quit();
}

void main();
