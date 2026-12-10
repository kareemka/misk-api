import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createSign } from 'crypto';
import { readFileSync } from 'fs';
import { In, Repository } from 'typeorm';

import { AppConfig } from '../../config/configuration';
import { DeviceToken } from './device-token.entity';
import { PushMessage } from './notification-messages';

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

interface FcmError {
  error?: { status?: string; details?: { errorCode?: string }[] };
}

/** Same id the Flutter app registers, so Android shows heads-up notifications. */
const CHANNEL_ID = 'misk_default';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

/**
 * Sends push notifications through Firebase Cloud Messaging (HTTP v1).
 * Uses only Node built-ins: a service-account JWT is exchanged for an access token
 * (cached until shortly before it expires). Without credentials it is disabled and
 * everything else keeps working.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private readonly account?: ServiceAccount;
  private accessToken?: { value: string; expiresAt: number };

  constructor(
    @InjectRepository(DeviceToken) private readonly devices: Repository<DeviceToken>,
    config: ConfigService<AppConfig, true>,
  ) {
    const path = config.get('firebase', { infer: true }).serviceAccountPath;
    if (!path) {
      this.logger.warn('FIREBASE_SERVICE_ACCOUNT_PATH is empty: push notifications are disabled');
      return;
    }
    try {
      this.account = JSON.parse(readFileSync(path, 'utf8')) as ServiceAccount;
      this.logger.log(`push notifications enabled (${this.account.project_id})`);
    } catch (error) {
      this.logger.error(`cannot read Firebase service account: ${(error as Error).message}`);
    }
  }

  get enabled(): boolean {
    return !!this.account;
  }

  // ── Devices ────────────────────────────────────────────

  /** Remembers a device for a user; a token that moves to another account follows the new owner. */
  async register(userId: string, token: string, platform: string): Promise<void> {
    await this.devices.upsert({ userId, token, platform, lastSeenAt: new Date() }, ['token']);
  }

  async unregister(userId: string, token: string): Promise<void> {
    await this.devices.delete({ userId, token });
  }

  // ── Sending ────────────────────────────────────────────

  /** Fire-and-forget: a failed push must never break the request that caused it. */
  notifyUsers(userIds: string[], message: PushMessage | null): void {
    if (!message || !this.account || userIds.length === 0) return;
    void this.sendToUsers(userIds, message).catch((error: Error) =>
      this.logger.warn(`push failed: ${error.message}`),
    );
  }

  private async sendToUsers(userIds: string[], message: PushMessage): Promise<void> {
    const rows = await this.devices.find({
      where: { userId: In(userIds) },
      select: { token: true },
    });
    if (rows.length === 0) return;
    const dead: string[] = [];
    await Promise.all(
      rows.map(async ({ token }) => {
        if ((await this.sendOne(token, message)) === 'dead') dead.push(token);
      }),
    );
    if (dead.length) await this.devices.delete({ token: In(dead) });
  }

  private async sendOne(token: string, message: PushMessage): Promise<'ok' | 'dead' | 'error'> {
    const account = this.account!;
    const response = await fetch(
      `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${await this.getAccessToken()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token,
            notification: { title: message.title, body: message.body },
            data: message.data,
            android: {
              priority: 'HIGH',
              notification: { channel_id: CHANNEL_ID, sound: 'default' },
            },
            apns: {
              headers: { 'apns-priority': '10' },
              payload: { aps: { sound: 'default', 'content-available': 1 } },
            },
          },
        }),
      },
    );
    if (response.ok) return 'ok';

    const body = (await response.json().catch(() => ({}))) as FcmError;
    const code = body.error?.details?.find((d) => d.errorCode)?.errorCode;
    // The app was uninstalled or the token rotated: forget this device.
    if (response.status === 404 || code === 'UNREGISTERED' || code === 'INVALID_ARGUMENT')
      return 'dead';
    this.logger.warn(`FCM ${response.status}: ${body.error?.status ?? 'unknown error'}`);
    return 'error';
  }

  private async getAccessToken(): Promise<string> {
    const now = Date.now();
    if (this.accessToken && this.accessToken.expiresAt - 60_000 > now)
      return this.accessToken.value;

    const account = this.account!;
    const iat = Math.floor(now / 1000);
    const encode = (value: object): string =>
      Buffer.from(JSON.stringify(value)).toString('base64url');
    const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
      iss: account.client_email,
      scope: SCOPE,
      aud: TOKEN_URL,
      iat,
      exp: iat + 3600,
    })}`;
    const signature = createSign('RSA-SHA256')
      .update(unsigned)
      .sign(account.private_key, 'base64url');

    const response = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${unsigned}.${signature}`,
      }),
    });
    if (!response.ok) throw new Error(`Google token request failed (${response.status})`);
    const json = (await response.json()) as { access_token: string; expires_in: number };
    this.accessToken = { value: json.access_token, expiresAt: now + json.expires_in * 1000 };
    return json.access_token;
  }
}
