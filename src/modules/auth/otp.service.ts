import { BadRequestException, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomInt, timingSafeEqual } from 'crypto';

import { AppConfig } from '../../config/configuration';
import { RedisService } from '../../redis/redis.service';
import { SmsSender } from './sms/sms.sender';

interface StoredOtp {
  hash: string;
  attempts: number;
}

/** One-time passwords kept in Redis (hashed), with resend cooldown and attempt limits. */
@Injectable()
export class OtpService {
  private readonly options: AppConfig['otp'];

  constructor(
    private readonly redis: RedisService,
    private readonly sms: SmsSender,
    config: ConfigService<AppConfig, true>,
  ) {
    this.options = config.get('otp', { infer: true });
  }

  async send(
    phone: string,
  ): Promise<{ expiresIn: number; resendIn: number; otpRequired: boolean; devCode?: string }> {
    const cooldown = await this.redis.ttl(this.key('cooldown', phone));
    if (cooldown > 0) {
      throw new HttpException(
        `انتظري ${cooldown} ثانية قبل طلب رمز جديد`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const sentThisHour = await this.redis.incr(this.key('hourly', phone), 3600);
    if (sentThisHour > this.options.maxPerHour) {
      throw new HttpException('تجاوزتِ عدد المحاولات، حاولي بعد ساعة', HttpStatus.TOO_MANY_REQUESTS);
    }

    const code = this.generate();
    const stored: StoredOtp = { hash: this.hash(phone, code), attempts: 0 };
    await this.redis.setJson(this.key('code', phone), stored, this.options.ttlSeconds);
    await this.redis.set(this.key('cooldown', phone), '1', this.options.resendSeconds);
    await this.sms.send(phone, this.buildMessage(code));

    return {
      expiresIn: this.options.ttlSeconds,
      resendIn: this.options.resendSeconds,
      otpRequired: true,
      ...(this.options.devMode ? { devCode: code } : {}),
    };
  }

  /** WhatsApp-formatted message: *bold*, ```monospace``` so the code is easy to copy. */
  private buildMessage(code: string): string {
    const minutes = Math.max(1, Math.round(this.options.ttlSeconds / 60));
    return [
      '🌸 *مسك*',
      '',
      'رمز التحقق الخاص بيچ :',
      '```' + code + '```',
      '',
      `⏳ صالح لمدة ${minutes} دقائق.`,
      '🔒 لا تشاركين الرمز مع أي أحد، فريق مسك ما يطلبه منچ أبداً.',
    ].join('\n');
  }

  /** Throws when the code is wrong/expired; consumes it when correct. */
  async verify(phone: string, code: string): Promise<void> {
    const key = this.key('code', phone);
    const stored = await this.redis.getJson<StoredOtp>(key);
    if (!stored) {
      throw new BadRequestException('انتهت صلاحية الرمز، اطلبي رمزاً جديداً');
    }

    const expected = Buffer.from(stored.hash, 'hex');
    const actual = Buffer.from(this.hash(phone, code), 'hex');
    if (expected.length === actual.length && timingSafeEqual(expected, actual)) {
      await this.redis.del(key, this.key('cooldown', phone));
      return;
    }

    stored.attempts += 1;
    if (stored.attempts >= this.options.maxAttempts) {
      await this.redis.del(key);
      throw new BadRequestException('تجاوزتِ عدد المحاولات، اطلبي رمزاً جديداً');
    }
    await this.redis.client.set(key, JSON.stringify(stored), 'KEEPTTL');
    const left = this.options.maxAttempts - stored.attempts;
    throw new BadRequestException(`الرمز غير صحيح، باقي ${left} محاولات`);
  }

  private generate(): string {
    const max = 10 ** this.options.length;
    return randomInt(0, max).toString().padStart(this.options.length, '0');
  }

  private hash(phone: string, code: string): string {
    return createHash('sha256').update(`${phone}:${code}`).digest('hex');
  }

  private key(kind: 'code' | 'cooldown' | 'hourly', phone: string): string {
    return `auth:otp:${kind}:${phone}`;
  }
}
