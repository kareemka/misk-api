import 'reflect-metadata';

import { productionProblems, sharedSecretProblems, validateEnv } from './env.validation';

const good = {
  NODE_ENV: 'production',
  DB_HOST: 'db',
  DB_USERNAME: 'misk',
  DB_PASSWORD: 'a-long-random-db-password',
  DB_NAME: 'misk',
  REDIS_HOST: 'redis',
  JWT_ACCESS_SECRET: 'a'.repeat(40),
  JWT_REFRESH_SECRET: 'b'.repeat(40),
  JWT_REGISTRATION_SECRET: 'c'.repeat(40),
  CORS_ORIGINS: 'https://admin.misk.iq',
  DB_SYNCHRONIZE: 'false',
  OTP_DEV_MODE: 'false',
};

describe('environment validation', () => {
  it('accepts a safe production configuration', () => {
    expect(productionProblems(good)).toEqual([]);
    expect(() => validateEnv(good)).not.toThrow();
  });

  it('refuses unsafe production settings', () => {
    const bad = {
      ...good,
      DB_SYNCHRONIZE: 'true',
      OTP_DEV_MODE: 'true',
      OTP_LOGIN_ENABLED: 'false',
      CORS_ORIGINS: '*',
      DB_PASSWORD: 'root',
      JWT_ACCESS_SECRET: 'change-me-access-secret-at-least-32-chars',
      ADMIN_PASSWORD: '12345',
      WAHA_URL: 'http://waha.local',
    };
    const problems = productionProblems(bad).join('\n');
    for (const key of ['DB_SYNCHRONIZE', 'OTP_DEV_MODE', 'OTP_LOGIN_ENABLED', 'CORS_ORIGINS', 'DB_PASSWORD', 'JWT_ACCESS_SECRET', 'ADMIN_PASSWORD', 'WAHA_URL']) {
      expect(problems).toContain(key);
    }
    expect(() => validateEnv(bad)).toThrow(/Unsafe environment/);
  });

  it('is relaxed in development', () => {
    expect(() => validateEnv({ ...good, NODE_ENV: 'development', DB_SYNCHRONIZE: 'true', CORS_ORIGINS: '*' })).not.toThrow();
  });

  it('never allows one secret for several token types', () => {
    const shared = { ...good, JWT_REFRESH_SECRET: good.JWT_ACCESS_SECRET };
    expect(sharedSecretProblems(shared)).toHaveLength(1);
    expect(() => validateEnv({ ...shared, NODE_ENV: 'development' })).toThrow(/different/);
  });
});
