import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { ALL_GOVERNORATES } from '../../common/enums';
import { RedisService } from '../../redis/redis.service';

/** Lower-cases Arabic text for loose matching (alef/yaa/taa-marbuta variants, diacritics). */
const normalize = (text: string): string =>
  text
    .replace(/[ً-ْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();

/** Substrings (normalised) that identify each governorate in a geocoder's `state` field. */
const ALIASES: Record<(typeof ALL_GOVERNORATES)[number], string[]> = {
  بغداد: ['بغداد'],
  البصرة: ['بصره'],
  نينوى: ['نينوي', 'موصل'],
  أربيل: ['اربيل', 'هولير'],
  السليمانية: ['سليمانيه'],
  دهوك: ['دهوك'],
  كركوك: ['كركوك'],
  الأنبار: ['انبار'],
  بابل: ['بابل'],
  كربلاء: ['كربلا'],
  النجف: ['نجف'],
  واسط: ['واسط'],
  ميسان: ['ميسان'],
  'ذي قار': ['ذي قار', 'ذيقار'],
  المثنى: ['مثني'],
  القادسية: ['قادسيه', 'ديوانيه'],
  'صلاح الدين': ['صلاح الدين'],
  ديالى: ['ديالي'],
};

/**
 * Finds which governorate a coordinate falls in using OpenStreetMap's Nominatim
 * (free, reverse geocoding). Results are cached in Redis, and a geocoder outage
 * never blocks users: an unknown result simply skips the check.
 */
@Injectable()
export class GeoService {
  private readonly logger = new Logger(GeoService.name);
  private readonly baseUrl: string;
  private readonly userAgent: string;

  constructor(
    config: ConfigService,
    private readonly redis: RedisService,
  ) {
    this.baseUrl = (
      config.get<string>('GEOCODER_URL') ?? 'https://nominatim.openstreetmap.org'
    ).replace(/\/+$/, '');
    this.userAgent = config.get<string>('GEOCODER_USER_AGENT') ?? 'MiskApp/1.0 (misk-backend)';
  }

  /** Governorate name (Arabic, as in GOVERNORATES) or null when it cannot be determined. */
  async governorateAt(latitude: number, longitude: number): Promise<string | null> {
    const key = `geo:gov:${latitude.toFixed(3)}:${longitude.toFixed(3)}`;
    const cached = await this.redis.get(key);
    if (cached) return cached;

    const found = await this.lookup(latitude, longitude);
    if (found) await this.redis.set(key, found, 7 * 24 * 3600);
    return found;
  }

  /** Throws when the point is inside a *different* known governorate. */
  async assertInside(governorate: string, latitude: number, longitude: number): Promise<void> {
    const actual = await this.governorateAt(latitude, longitude);
    if (actual && actual !== governorate) {
      throw new BadRequestException(`الموقع المحدد داخل محافظة ${actual} وليس ${governorate}`);
    }
  }

  private async lookup(latitude: number, longitude: number): Promise<string | null> {
    const url =
      `${this.baseUrl}/reverse?format=jsonv2&zoom=5&addressdetails=1&accept-language=ar` +
      `&lat=${latitude}&lon=${longitude}`;
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': this.userAgent, Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`geocoder responded ${res.status}`);
      const body = (await res.json()) as { address?: { state?: string; region?: string } };
      const name = normalize(body.address?.state ?? body.address?.region ?? '');
      const match = ALL_GOVERNORATES.find((g) => ALIASES[g].some((alias) => name.includes(alias)));
      if (!match)
        this.logger.warn(`Unrecognised governorate "${name}" at ${latitude},${longitude}`);
      return match ?? null;
    } catch (error) {
      this.logger.warn(`Governorate lookup skipped: ${(error as Error).message}`);
      return null;
    }
  }
}
