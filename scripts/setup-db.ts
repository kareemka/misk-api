/**
 * Creates the PostgreSQL role + database from .env, using your local admin account.
 * Works with Homebrew or Postgres.app (no Docker needed):
 *   npm run db:setup
 * If your admin account needs a password:  PGPASSWORD=xxx npm run db:setup
 * Different admin user:                    PGUSER=postgres npm run db:setup
 */
import 'dotenv/config';
import { userInfo } from 'os';
import { DataSource } from 'typeorm';
import Redis from 'ioredis';

const env = process.env;
const role = env.DB_USERNAME ?? 'misk';
const password = env.DB_PASSWORD ?? '';
const database = env.DB_NAME ?? 'misk';
const ident = (v: string) => `"${v.replace(/"/g, '""')}"`;

async function connectAsAdmin(): Promise<DataSource> {
  const candidates = [env.PGUSER, userInfo().username, 'postgres'].filter(Boolean) as string[];
  for (const user of [...new Set(candidates)]) {
    const admin = new DataSource({
      type: 'postgres',
      host: env.DB_HOST ?? 'localhost',
      port: Number(env.DB_PORT ?? 5432),
      username: user,
      password: env.PGPASSWORD,
      database: 'postgres',
    });
    try {
      await admin.initialize();
      console.log(`✓ متصلة بـ PostgreSQL كـ "${user}"`);
      return admin;
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ECONNREFUSED') {
        throw new Error(
          'PostgreSQL مو شغال. شغّليه: brew services start postgresql@17 (أو افتحي Postgres.app)',
        );
      }
    }
  }
  throw new Error(
    'ما گدرت أتصل بحساب مدير. جربي: PGUSER=postgres PGPASSWORD=كلمة_السر npm run db:setup',
  );
}

async function main(): Promise<void> {
  const admin = await connectAsAdmin();
  try {
    const roleExists = await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
    const verb = roleExists.length ? 'ALTER' : 'CREATE';
    // Role names/passwords cannot be bound parameters in DDL; they are quoted safely.
    await admin.query(
      `${verb} ROLE ${ident(role)} WITH LOGIN PASSWORD '${password.replace(/'/g, "''")}'`,
    );
    console.log(`✓ المستخدم "${role}" ${roleExists.length ? 'محدّث' : 'تم إنشاؤه'}`);

    const dbExists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
    if (!dbExists.length) {
      await admin.query(`CREATE DATABASE ${ident(database)} OWNER ${ident(role)}`);
      console.log(`✓ قاعدة البيانات "${database}" تم إنشاؤها`);
    } else {
      await admin.query(`ALTER DATABASE ${ident(database)} OWNER TO ${ident(role)}`);
      console.log(`✓ قاعدة البيانات "${database}" موجودة`);
    }
  } finally {
    await admin.destroy();
  }

  const redis = new Redis({
    host: env.REDIS_HOST ?? 'localhost',
    port: Number(env.REDIS_PORT ?? 6379),
    password: env.REDIS_PASSWORD || undefined,
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    retryStrategy: () => null,
  });
  try {
    await redis.connect();
    await redis.ping();
    console.log('✓ Redis شغال');
  } catch {
    console.warn('⚠ Redis مو شغال. ثبّتيه وشغّليه: brew install redis && brew services start redis');
  } finally {
    redis.disconnect();
  }

  console.log('\nجاهز ✅  الخطوة التالية: npm run start:dev  ثم npm run seed');
}

main().catch((error: Error) => {
  console.error(`✗ ${error.message}`);
  process.exit(1);
});
