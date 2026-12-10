import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';

import { AppConfig } from '../../config/configuration';

import { UserRole } from '../../common/enums';
import { normalizeIraqiPhone } from '../../common/utils/phone.util';
import { GeoService } from '../geo/geo.service';
import { SessionService } from '../../security/session.service';
import { AdminSession, AdminsService } from '../admins/admins.service';
import { ExpertsService } from '../experts/experts.service';
import { User } from '../users/user.entity';
import { UsersService } from '../users/users.service';
import { RegisterCustomerDto, RegisterExpertDto } from './dto/auth.dto';
import { NotificationsService } from '../notifications/notifications.service';
import { OtpService } from './otp.service';
import { AuthTokens, TokenService } from './token.service';

export interface AuthResult extends AuthTokens {
  user: User;
}

export type VerifyOtpResult =
  | ({ isNewUser: false } & AuthResult)
  | { isNewUser: true; phone: string; registrationToken: string };

/**
 * Phone-first authentication:
 *  1. request an OTP  →  2. verify it
 *  3a. existing number → signed in
 *  3b. new number      → registration token → register as customer or expert
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly users: UsersService,
    private readonly experts: ExpertsService,
    private readonly otp: OtpService,
    private readonly tokens: TokenService,
    private readonly sessions: SessionService,
    private readonly geo: GeoService,
    private readonly admins: AdminsService,
    private readonly notifications: NotificationsService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.loginOtp = config.get('otp', { infer: true }).loginEnabled;
  }

  private readonly loginOtp: boolean;

  async requestOtp(rawPhone: string) {
    const phone = this.phone(rawPhone);
    // Temporary: an existing account signs in without a code. New numbers still verify.
    if (await this.skipsOtp(phone)) return { expiresIn: 0, resendIn: 0, otpRequired: false };
    return this.otp.send(phone);
  }

  /** True when OTP_LOGIN_ENABLED=false and this number already has a (non-admin) account. */
  private async skipsOtp(phone: string): Promise<boolean> {
    if (this.loginOtp) return false;
    const existing = await this.users.findByPhone(phone);
    return !!existing && existing.role !== UserRole.ADMIN;
  }

  async verifyOtp(rawPhone: string, code: string): Promise<VerifyOtpResult> {
    const phone = this.phone(rawPhone);
    if (!(await this.skipsOtp(phone))) await this.otp.verify(phone, code);

    const existing = await this.users.findByPhone(phone);
    if (!existing) {
      return {
        isNewUser: true,
        phone,
        registrationToken: await this.tokens.issueRegistrationToken(phone),
      };
    }
    if (existing.role === UserRole.ADMIN) {
      throw new ForbiddenException('حسابات الإدارة تدخل من لوحة التحكم برقم الهاتف والرمز');
    }
    return { isNewUser: false, ...(await this.signIn(existing.id)) };
  }

  async registerCustomer(dto: RegisterCustomerDto): Promise<AuthResult> {
    const phone = await this.claimPhone(dto.registrationToken);
    await this.geo.assertInside(dto.governorate, dto.latitude, dto.longitude);
    const user = await this.users.create({
      phone,
      fullName: dto.fullName,
      role: UserRole.CUSTOMER,
      governorate: dto.governorate,
      area: dto.area,
      address: dto.address,
      latitude: dto.latitude,
      longitude: dto.longitude,
      birthDate: dto.birthDate,
    });
    return this.signIn(user.id);
  }

  async registerExpert(dto: RegisterExpertDto): Promise<AuthResult> {
    const phone = await this.claimPhone(dto.registrationToken);
    await this.geo.assertInside(dto.governorate, dto.latitude, dto.longitude);
    const userId = await this.dataSource.transaction(async (manager) => {
      const user = await this.users.create(
        {
          phone,
          fullName: dto.fullName,
          role: UserRole.EXPERT,
          governorate: dto.governorate,
          area: dto.area,
          latitude: dto.latitude,
          longitude: dto.longitude,
          birthDate: dto.birthDate,
        },
        manager,
      );
      await this.experts.createForUser(manager, user.id, dto);
      return user.id;
    });
    this.notifications.toAdmins(
      'expert_application',
      'طلب انضمام خبيرة',
      `${dto.fullName} قدمت طلب انضمام للمراجعة`,
      { userId },
    );
    return this.signIn(userId);
  }

  async refresh(refreshToken: string): Promise<AuthResult | AdminSession> {
    const id = await this.tokens.consumeRefreshToken(refreshToken);
    // Admins live in their own table; their refresh tokens come through here too.
    if (await this.admins.findById(id)) return this.admins.sessionFor(id);
    return this.signIn(id);
  }

  logout(refreshToken: string): Promise<void> {
    return this.tokens.revoke(refreshToken);
  }

  logoutEverywhere(userId: string): Promise<void> {
    return this.sessions.revokeAll(userId);
  }

  // ── Helpers ────────────────────────────────────────────

  private async signIn(userId: string): Promise<AuthResult> {
    const user = await this.users.findById(userId);
    await this.users.markLoggedIn(user);
    return { ...(await this.tokens.issue(user)), user };
  }

  private async claimPhone(registrationToken: string): Promise<string> {
    const phone = await this.tokens.readRegistrationToken(registrationToken);
    if (await this.users.findByPhone(phone)) {
      throw new ConflictException('هذا الرقم مسجل مسبقاً، سجّلي الدخول');
    }
    return phone;
  }

  private phone(raw: string): string {
    const phone = normalizeIraqiPhone(raw);
    if (!phone) throw new BadRequestException('رقم الهاتف غير صحيح، مثال: 07701234567');
    return phone;
  }
}
