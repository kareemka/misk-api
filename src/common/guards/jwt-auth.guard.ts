import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';

import { AppConfig } from '../../config/configuration';
import { jwtVerifyDefaults } from '../../security/jwt.constants';
import { SessionService } from '../../security/session.service';
import { AuthUser, IS_PUBLIC_KEY } from '../decorators/auth.decorators';

interface AccessClaims extends AuthUser {
  typ?: string;
  ver?: number;
}

/**
 * Global guard: every route requires a valid Bearer access token unless marked @Public().
 * Besides the signature it checks token type, issuer/audience/algorithm and that the
 * token version still matches the user (revoked / blocked users are rejected at once).
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly sessions: SessionService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    if (type !== 'Bearer' || !token) {
      throw new UnauthorizedException('يرجى تسجيل الدخول');
    }

    let claims: AccessClaims;
    try {
      claims = await this.jwt.verifyAsync<AccessClaims>(token, {
        ...jwtVerifyDefaults,
        secret: this.config.get('jwt', { infer: true }).accessSecret,
      });
      if (claims.typ !== 'access' || typeof claims.ver !== 'number') throw new Error('bad claims');
    } catch {
      throw new UnauthorizedException('انتهت الجلسة، سجّلي الدخول مرة ثانية');
    }

    if (!(await this.sessions.isValid(claims.sub, claims.ver!))) {
      throw new UnauthorizedException('انتهت الجلسة، سجّلي الدخول مرة ثانية');
    }

    request.user = { sub: claims.sub, role: claims.role, phone: claims.phone };
    return true;
  }
}
