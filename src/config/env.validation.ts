import { plainToInstance } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MinLength,
  validateSync,
} from 'class-validator';
import { Type } from 'class-transformer';

import { MIN_PASSWORD_LENGTH } from '../common/password-policy';

/** Fails fast at boot when a required environment variable is missing or invalid. */
class EnvironmentVariables {
  @IsOptional()
  @IsIn(['development', 'production', 'test'])
  NODE_ENV?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  PORT?: number;

  @IsString()
  @IsNotEmpty()
  DB_HOST!: string;

  @IsString()
  @IsNotEmpty()
  DB_USERNAME!: string;

  @IsString()
  DB_PASSWORD!: string;

  @IsString()
  @IsNotEmpty()
  DB_NAME!: string;

  @IsString()
  @IsNotEmpty()
  REDIS_HOST!: string;

  @IsString()
  @MinLength(32)
  JWT_ACCESS_SECRET!: string;

  @IsString()
  @MinLength(32)
  JWT_REFRESH_SECRET!: string;

  @IsString()
  @MinLength(32)
  JWT_REGISTRATION_SECRET!: string;
}

const PLACEHOLDER = /change-?me|example|your[-_ ]|secret-here|password123/i;
const WEAK_DB_PASSWORDS = ['', 'root', 'postgres', 'password', 'admin', '123456'];

/**
 * Things that must never be true on a live server. They are only enforced when
 * NODE_ENV=production, so local development stays easy. Returned as readable lines.
 */
export function productionProblems(config: Record<string, unknown>): string[] {
  const get = (key: string): string => String(config[key] ?? '').trim();
  const isTrue = (key: string): boolean => ['true', '1', 'yes'].includes(get(key).toLowerCase());
  const problems: string[] = [];

  if (isTrue('DB_SYNCHRONIZE')) problems.push('DB_SYNCHRONIZE must be false (it can drop columns); use migrations');
  if (isTrue('OTP_DEV_MODE')) problems.push('OTP_DEV_MODE must be false (it returns login codes in API responses)');
  if (get('OTP_LOGIN_ENABLED').toLowerCase() === 'false') {
    problems.push('OTP_LOGIN_ENABLED must not be false (accounts would sign in without a code)');
  }
  if (!get('CORS_ORIGINS') || get('CORS_ORIGINS') === '*') {
    problems.push('CORS_ORIGINS must list the allowed origins, not *');
  }
  if (WEAK_DB_PASSWORDS.includes(get('DB_PASSWORD'))) problems.push('DB_PASSWORD is empty or a well-known default');
  for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'JWT_REGISTRATION_SECRET']) {
    if (PLACEHOLDER.test(get(key))) problems.push(`${key} still looks like a placeholder`);
  }
  const adminPassword = get('ADMIN_PASSWORD');
  if (adminPassword && (adminPassword.length < MIN_PASSWORD_LENGTH || PLACEHOLDER.test(adminPassword))) {
    problems.push(`ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters and not a placeholder`);
  }
  if (get('WAHA_URL') && !get('WAHA_URL').startsWith('https://')) problems.push('WAHA_URL must use https://');
  if (get('WAHA_URL') && !get('WAHA_API_KEY')) problems.push('WAHA_API_KEY is required when WAHA_URL is set');
  return problems;
}

/** Wrong in every environment: one secret reused for different kinds of token. */
export function sharedSecretProblems(config: Record<string, unknown>): string[] {
  const keys = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'JWT_REGISTRATION_SECRET'];
  const values = keys.map((k) => String(config[k] ?? ''));
  return values.some((v, i) => values.indexOf(v) !== i)
    ? ['The three JWT secrets must all be different from each other']
    : [];
}

export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  const validated = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });
  const errors = validateSync(validated, { skipMissingProperties: false });
  if (errors.length > 0) {
    const details = errors
      .map((e) => `${e.property}: ${Object.values(e.constraints ?? {}).join(', ')}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  const extra = [
    ...sharedSecretProblems(config),
    ...(config.NODE_ENV === 'production' ? productionProblems(config) : []),
  ];
  if (extra.length > 0) {
    throw new Error(`Unsafe environment configuration:\n${extra.map((e) => `- ${e}`).join('\n')}`);
  }
  return config;
}
