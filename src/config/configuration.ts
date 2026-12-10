/**
 * Typed application configuration, built once from environment variables.
 * Access it with `ConfigService<AppConfig, true>`, e.g. `config.get('jwt', { infer: true })`.
 */
export interface AppConfig {
  app: {
    env: string;
    port: number;
    apiPrefix: string;
    corsOrigins: string[] | '*';
  };
  database: {
    host: string;
    port: number;
    username: string;
    password: string;
    name: string;
    synchronize: boolean;
    logging: boolean;
  };
  redis: {
    host: string;
    port: number;
    password?: string;
    db: number;
  };
  jwt: {
    accessSecret: string;
    /** Access token lifetime in seconds. */
    accessTtlSeconds: number;
    refreshSecret: string;
    refreshTtlDays: number;
    registrationSecret: string;
  };
  otp: {
    length: number;
    ttlSeconds: number;
    resendSeconds: number;
    maxAttempts: number;
    maxPerHour: number;
    /** false = existing accounts sign in without a code (temporary). New numbers still verify. */
    loginEnabled: boolean;
    devMode: boolean;
  };
  waha: {
    url: string;
    apiKey: string;
    session: string;
  };
  admin: {
    phone: string;
    name: string;
  };
  wallet: {
    /** An expert only receives a request if her wallet covers this % of the service price. */
    minPercent: number;
    /** Taken from her wallet when a service is completed, as a % of its price. */
    commissionPercent: number;
  };
  firebase: {
    /** Path to the service-account JSON (Firebase console → Project settings → Service accounts). */
    serviceAccountPath: string;
  };
  dispatch: {
    /** Search radii in km, nearest first; the last ring is unlimited (whole governorate). */
    ringsKm: number[];
    /** How many experts get the request at the same time. */
    waveSize: number;
    /** Seconds an expert has to answer before the request moves on. */
    offerTtlSeconds: number;
    tickMs: number;
  };
}

const bool = (value: string | undefined, fallback = false): boolean =>
  value === undefined ? fallback : ['true', '1', 'yes'].includes(value.toLowerCase());

const int = (value: string | undefined, fallback: number): number => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isNaN(parsed) ? fallback : parsed;
};

export default (): AppConfig => {
  const env = process.env;
  const origins = env.CORS_ORIGINS ?? '*';
  return {
    app: {
      env: env.NODE_ENV ?? 'development',
      port: int(env.PORT, 3000),
      apiPrefix: env.API_PREFIX ?? 'api/v1',
      corsOrigins: origins === '*' ? '*' : origins.split(',').map((o) => o.trim()),
    },
    database: {
      host: env.DB_HOST ?? 'localhost',
      port: int(env.DB_PORT, 5432),
      username: env.DB_USERNAME ?? 'misk',
      password: env.DB_PASSWORD ?? '',
      name: env.DB_NAME ?? 'misk',
      synchronize: bool(env.DB_SYNCHRONIZE),
      logging: bool(env.DB_LOGGING),
    },
    redis: {
      host: env.REDIS_HOST ?? 'localhost',
      port: int(env.REDIS_PORT, 6379),
      password: env.REDIS_PASSWORD || undefined,
      db: int(env.REDIS_DB, 0),
    },
    jwt: {
      accessSecret: env.JWT_ACCESS_SECRET ?? '',
      accessTtlSeconds: int(env.JWT_ACCESS_TTL_SECONDS, 900),
      refreshSecret: env.JWT_REFRESH_SECRET ?? '',
      refreshTtlDays: int(env.JWT_REFRESH_TTL_DAYS, 365),
      registrationSecret: env.JWT_REGISTRATION_SECRET ?? '',
    },
    otp: {
      length: int(env.OTP_LENGTH, 6),
      ttlSeconds: int(env.OTP_TTL_SECONDS, 300),
      resendSeconds: int(env.OTP_RESEND_SECONDS, 60),
      maxAttempts: int(env.OTP_MAX_ATTEMPTS, 5),
      maxPerHour: int(env.OTP_MAX_PER_HOUR, 5),
      loginEnabled: env.OTP_LOGIN_ENABLED !== 'false',
      devMode: bool(env.OTP_DEV_MODE),
    },
    waha: {
      url: (env.WAHA_URL ?? '').replace(/\/+$/, ''),
      apiKey: env.WAHA_API_KEY ?? '',
      session: env.WAHA_SESSION ?? 'default',
    },
    wallet: {
      minPercent: int(env.WALLET_MIN_PERCENT, 20),
      commissionPercent: int(env.WALLET_COMMISSION_PERCENT, 20),
    },
    firebase: { serviceAccountPath: env.FIREBASE_SERVICE_ACCOUNT_PATH ?? '' },
    dispatch: {
      ringsKm: (env.DISPATCH_RINGS_KM ?? '3,6,10,20,40')
        .split(',')
        .map((n) => Number(n.trim()))
        .filter((n) => n > 0),
      waveSize: int(env.DISPATCH_WAVE_SIZE, 2),
      offerTtlSeconds: int(env.DISPATCH_OFFER_TTL_SECONDS, 45),
      tickMs: int(env.DISPATCH_TICK_MS, 3000),
    },
    admin: {
      phone: env.ADMIN_PHONE ?? '',
      name: env.ADMIN_NAME ?? 'Admin',
    },
  };
};
