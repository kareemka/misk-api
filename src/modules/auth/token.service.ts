import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';

import { AuthUser } from '../../common/decorators/auth.decorators';
import { AppConfig } from '../../config/configuration';
import { RedisService } from '../../redis/redis.service';
import { jwtSignDefaults, jwtVerifyDefaults } from '../../security/jwt.constants';
import { SessionService } from '../../security/session.service';
import { User } from '../users/user.entity';

/** How long a refresh token that was just used keeps working (covers lost responses). */
const REFRESH_GRACE_MS = 60 * 60 * 1000;

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  /** Access token lifetime in seconds. */
  expiresIn: number;
}

interface AccessPayload extends AuthUser {
  typ: 'access';
  ver: number;
}

interface RefreshPayload {
  sub: string;
  jti: string;
  ver: number;
  typ: 'refresh';
}

interface RegistrationPayload {
  phone: string;
  typ: 'registration';
}

/**
 * Issues and validates JWTs.
 *
 * - A separate secret per token type; algorithm, issuer and audience are pinned.
 * - Access tokens are short-lived and carry the user's token version.
 * - Refresh tokens last a long time and are rotated on every use, so an active
 *   user never has to sign in again; only an explicit sign-out ends a session.
 * - Redis keeps a *denylist* of used/revoked refresh tokens (not an allowlist), so
 *   losing Redis never signs anybody out. A token that was just used still works
 *   for a grace period: a flaky connection that loses the response of a refresh,
 *   or an app killed before saving the new tokens, can safely retry.
 */
@Injectable()
export class TokenService {
  private readonly options: AppConfig['jwt'];

  constructor(
    private readonly jwt: JwtService,
    private readonly redis: RedisService,
    private readonly sessions: SessionService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.options = config.get('jwt', { infer: true });
  }

  async issue(user: Pick<User, 'id' | 'role' | 'phone' | 'tokenVersion'>): Promise<AuthTokens> {
    const access: AccessPayload = {
      sub: user.id,
      role: user.role,
      phone: user.phone,
      ver: user.tokenVersion,
      typ: 'access',
    };
    const accessToken = await this.jwt.signAsync(access, {
      ...jwtSignDefaults,
      secret: this.options.accessSecret,
      expiresIn: this.options.accessTtlSeconds,
    });

    const jti = randomUUID();
    const ttl = this.options.refreshTtlDays * 24 * 3600;
    const refresh: RefreshPayload = { sub: user.id, jti, ver: user.tokenVersion, typ: 'refresh' };
    const refreshToken = await this.jwt.signAsync(refresh, {
      ...jwtSignDefaults,
      secret: this.options.refreshSecret,
      expiresIn: ttl,
    });

    return { accessToken, refreshToken, expiresIn: this.options.accessTtlSeconds };
  }

  /**
   * Validates a refresh token and marks it used. Returns the user id.
   * Only the replayed token is refused; the user's other devices stay signed in.
   */
  async consumeRefreshToken(token: string): Promise<string> {
    const payload = await this.verify<RefreshPayload>(token, this.options.refreshSecret, 'refresh');
    const key = this.refreshKey(payload.sub, payload.jti);

    const usedAt = await this.redis.get(key);
    if (usedAt !== null && Date.now() - Number(usedAt) > REFRESH_GRACE_MS) {
      throw new UnauthorizedException('انتهت الجلسة، سجّلي الدخول مرة ثانية');
    }
    if (usedAt === null)
      await this.redis.set(key, String(Date.now()), this.options.refreshTtlDays * 24 * 3600);

    if (!(await this.sessions.isValid(payload.sub, payload.ver))) {
      throw new UnauthorizedException('انتهت الجلسة، سجّلي الدخول مرة ثانية');
    }
    return payload.sub;
  }

  /** Sign-out of one device: its refresh token stops working immediately. */
  async revoke(token: string): Promise<void> {
    try {
      const payload = await this.verify<RefreshPayload>(
        token,
        this.options.refreshSecret,
        'refresh',
      );
      await this.redis.set(
        this.refreshKey(payload.sub, payload.jti),
        '0',
        this.options.refreshTtlDays * 24 * 3600,
      );
    } catch {
      // Logging out with an invalid token is a no-op.
    }
  }

  async issueRegistrationToken(phone: string): Promise<string> {
    return this.jwt.signAsync({ phone, typ: 'registration' } satisfies RegistrationPayload, {
      ...jwtSignDefaults,
      secret: this.options.registrationSecret,
      expiresIn: 30 * 60,
    });
  }

  async readRegistrationToken(token: string): Promise<string> {
    const payload = await this.verify<RegistrationPayload>(
      token,
      this.options.registrationSecret,
      'registration',
    );
    return payload.phone;
  }

  private async verify<T extends { typ: string }>(
    token: string,
    secret: string,
    typ: T['typ'],
  ): Promise<T> {
    try {
      const payload = await this.jwt.verifyAsync<T>(token, { ...jwtVerifyDefaults, secret });
      if (payload.typ !== typ) throw new Error('wrong token type');
      return payload;
    } catch {
      throw new UnauthorizedException(
        typ === 'registration' ? 'انتهت مهلة التسجيل، أعيدي التحقق من رقمج' : 'جلسة غير صالحة',
      );
    }
  }

  private refreshKey(userId: string, jti: string): string {
    return `auth:refresh:${userId}:${jti}`;
  }
}
