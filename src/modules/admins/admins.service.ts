import { HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { UserRole } from '../../common/enums';
import { normalizeIraqiPhone } from '../../common/utils/phone.util';
import { DUMMY_HASH, hashPassword, verifyPassword } from '../../common/utils/password.util';
import { RedisService } from '../../redis/redis.service';
import { AuthTokens, TokenService } from '../auth/token.service';
import { Admin } from './admin.entity';
import { MIN_PASSWORD_LENGTH } from '../../common/password-policy';

export { MIN_PASSWORD_LENGTH };
const MAX_FAILURES = 5;
const LOCK_SECONDS = 15 * 60;

export interface AdminSession extends AuthTokens {
  user: AdminProfile;
}

export interface AdminProfile {
  id: string;
  phone: string;
  fullName: string;
  role: UserRole.ADMIN;
}

@Injectable()
export class AdminsService {
  constructor(
    @InjectRepository(Admin) private readonly admins: Repository<Admin>,
    private readonly tokens: TokenService,
    private readonly redis: RedisService,
  ) {}

  /** Phone + password sign-in with a lockout after repeated failures. */
  async login(rawPhone: string, password: string): Promise<AdminSession> {
    const phone = normalizeIraqiPhone(rawPhone);
    const failKey = `admin:fail:${phone ?? rawPhone.slice(0, 20)}`;

    const failures = Number((await this.redis.get(failKey)) ?? 0);
    if (failures >= MAX_FAILURES) {
      const minutes = Math.ceil(Math.max(await this.redis.ttl(failKey), 60) / 60);
      throw new HttpException(
        `محاولات كثيرة خاطئة، حاولي بعد ${minutes} دقيقة`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const admin = phone ? await this.admins.findOne({ where: { phone } }) : null;
    // Always run one hash check so response time doesn't reveal whether the phone exists.
    const valid = await verifyPassword(password, admin?.passwordHash ?? DUMMY_HASH);

    if (!admin || !valid || !admin.isActive) {
      await this.redis.incr(failKey, LOCK_SECONDS);
      throw new UnauthorizedException('رقم الهاتف أو الرمز غير صحيح');
    }

    await this.redis.del(failKey);
    await this.admins.update(admin.id, { lastLoginAt: new Date() });
    return this.issue(admin);
  }

  async findById(id: string): Promise<Admin | null> {
    return this.admins.findOne({ where: { id } });
  }

  /** Used when a refresh token of an admin is exchanged. */
  async sessionFor(id: string): Promise<AdminSession> {
    const admin = await this.findById(id);
    if (!admin || !admin.isActive)
      throw new UnauthorizedException('انتهت الجلسة، سجّلي الدخول مرة ثانية');
    return this.issue(admin);
  }

  profile(admin: Admin): AdminProfile {
    return { id: admin.id, phone: admin.phone, fullName: admin.fullName, role: UserRole.ADMIN };
  }

  /** Creates the admin, or resets name/password when the phone already exists. */
  async upsert(rawPhone: string, fullName: string, password: string): Promise<Admin> {
    const phone = normalizeIraqiPhone(rawPhone);
    if (!phone) throw new Error('رقم الهاتف غير صحيح');
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw new Error(`الرمز يجب أن لا يقل عن ${MIN_PASSWORD_LENGTH} أحرف`);
    }
    const passwordHash = await hashPassword(password);
    const existing = await this.admins.findOne({ where: { phone } });
    if (existing) {
      existing.fullName = fullName;
      existing.passwordHash = passwordHash;
      existing.isActive = true;
      existing.tokenVersion += 1; // a password change signs the admin out everywhere
      return this.admins.save(existing);
    }
    return this.admins.save(this.admins.create({ phone, fullName, passwordHash }));
  }

  private async issue(admin: Admin): Promise<AdminSession> {
    const tokens = await this.tokens.issue({
      id: admin.id,
      role: UserRole.ADMIN,
      phone: admin.phone,
      tokenVersion: admin.tokenVersion,
    });
    return { ...tokens, user: this.profile(admin) };
  }
}
