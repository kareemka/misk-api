import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Port for sending SMS. Swap `ConsoleSmsSender` for a real provider
 * (e.g. an Iraqi SMS gateway or WhatsApp OTP) without touching the auth logic.
 */
export abstract class SmsSender {
  abstract send(phone: string, message: string): Promise<void>;
}

@Injectable()
export class ConsoleSmsSender extends SmsSender {
  private readonly logger = new Logger('SMS');

  async send(phone: string, message: string): Promise<void> {
    this.logger.log(`→ ${phone}: ${message}`);
  }
}

/** Sends the message through a WAHA (WhatsApp HTTP API) instance. */
@Injectable()
export class WahaSmsSender extends SmsSender {
  private readonly logger = new Logger('WhatsApp');
  private readonly url: string;
  private readonly apiKey: string;
  private readonly session: string;

  constructor(config: ConfigService) {
    super();
    this.url = config.getOrThrow<string>('waha.url');
    this.apiKey = config.getOrThrow<string>('waha.apiKey');
    this.session = config.getOrThrow<string>('waha.session');
  }

  async send(phone: string, message: string): Promise<void> {
    const chatId = `${phone.replace(/\D/g, '')}@c.us`;
    try {
      const res = await fetch(`${this.url}/api/sendText`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': this.apiKey },
        body: JSON.stringify({ session: this.session, chatId, text: message }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        const detail = (await res.text().catch(() => '')).slice(0, 300);
        throw new Error(`WAHA responded ${res.status}: ${detail}`);
      }
    } catch (error) {
      this.logger.error(`Failed to send WhatsApp message: ${(error as Error).message}`);
      throw new ServiceUnavailableException('تعذر إرسال رمز التحقق حالياً، حاولي بعد قليل');
    }
  }
}
