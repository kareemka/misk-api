import {
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import type { IncomingMessage, Server } from 'http';
import type { Duplex } from 'stream';
import { Repository } from 'typeorm';
import { RawData, WebSocket, WebSocketServer } from 'ws';

import { AuthUser } from '../../common/decorators/auth.decorators';
import { BookingStatus, UserRole } from '../../common/enums';
import { haversineKm } from '../../common/utils/geo.util';
import { AppConfig } from '../../config/configuration';
import { RedisService } from '../../redis/redis.service';
import { jwtVerifyDefaults } from '../../security/jwt.constants';
import { SessionService } from '../../security/session.service';
import { Booking } from '../bookings/booking.entity';
import type { ChatMessageView } from '../chat/dto/chat.dto';
import { NotificationsService } from '../notifications/notifications.service';

/** Messages the server pushes to apps. Compact keys keep the payload tiny. */
export type ServerMessage =
  | { t: 'ready' }
  | { t: 'pong' }
  | { t: 'reauth' }
  | { t: 'err'; message: string }
  | { t: 'snap'; bookingId: string; status: BookingStatus; loc: TrackPoint | null }
  | { t: 'loc'; bookingId: string; loc: TrackPoint }
  | { t: 'ack'; everySec: number }
  | { t: 'booking'; bookingId: string; status: BookingStatus }
  | { t: 'offers' }
  | { t: 'notif' }
  | { t: 'chat'; bookingId: string; message: ChatMessageView };

export interface TrackPoint {
  lat: number;
  lng: number;
  /** Heading in degrees (0–360) if the phone knows it. */
  hdg?: number;
  /** Speed in km/h. */
  spd?: number;
  distKm: number | null;
  etaMin: number | null;
  /** Unix ms when the expert's phone took the fix. */
  at: number;
}

interface Client {
  socket: WebSocket;
  user?: AuthUser;
  expiresAt: number;
  alive: boolean;
  watching: Set<string>;
  lastLocAt: number;
  reauthAsked: boolean;
}

/** What the tracker needs to know about a booking; cached briefly to avoid a DB hit per fix. */
interface TrackMeta {
  expertId: string | null;
  customerId: string;
  status: BookingStatus;
  lat: number | null;
  lng: number | null;
  loadedAt: number;
}

const PATH = '/ws';
const MAX_PAYLOAD = 2048;
const AUTH_TIMEOUT_MS = 8000;
const HEARTBEAT_MS = 30_000;
const MIN_FIX_GAP_MS = 2500; // server-side flood guard (apps send every 5 s or slower)
const WATCHED_EVERY_SEC = 5;
const UNWATCHED_EVERY_SEC = 20;
const MAX_SOCKETS_PER_USER = 4;
const META_TTL_MS = 60_000;
const LAST_FIX_TTL_SECONDS = 900;
/** Straight-line distance → road distance, and an average city speed for the ETA. */
const ROAD_FACTOR = 1.3;
const CITY_SPEED_KMH = 25;
const TRACKING_STATUSES = [BookingStatus.ON_THE_WAY, BookingStatus.ARRIVED];
/** An HTTP poll counts as "someone is watching" for this long. */
const POLL_WATCH_MS = 20_000;

/**
 * One WebSocket per signed-in app (path `/ws`):
 *
 *  - pushes booking status changes and new-offer hints (so apps do not poll),
 *  - relays the expert's live position to the customer who watches that booking.
 *
 * Load stays low by design: fixes are only accepted while the booking is
 * on-the-way/arrived, they are dropped when they come too fast, the expert's
 * phone is told to slow down when nobody is watching, and only people who
 * subscribed to that booking receive anything.
 */
@Injectable()
export class RealtimeService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeService.name);
  private wss?: WebSocketServer;
  private heartbeat?: NodeJS.Timeout;
  private server?: Server;
  private readonly upgradeHandler = (req: IncomingMessage, socket: Duplex, head: Buffer): void => {
    const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (pathname !== PATH) return; // not ours: leave it to other upgrade listeners
    this.wss?.handleUpgrade(req, socket, head, (ws) => this.wss?.emit('connection', ws, req));
  };

  private readonly byUser = new Map<string, Set<Client>>();
  private readonly watchers = new Map<string, Set<Client>>();
  private readonly meta = new Map<string, TrackMeta>();
  /** When each booking was last polled over HTTP (apps whose socket is down). */
  private readonly polledAt = new Map<string, number>();

  constructor(
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    private readonly adapterHost: HttpAdapterHost,
    private readonly jwt: JwtService,
    private readonly sessions: SessionService,
    private readonly redis: RedisService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly notifications: NotificationsService,
  ) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.server = this.adapterHost.httpAdapter.getHttpServer() as Server;
    this.wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });
    this.wss.on('connection', (socket) => this.onConnection(socket));
    this.server.on('upgrade', this.upgradeHandler);
    this.heartbeat = setInterval(() => this.beat(), HEARTBEAT_MS);
    this.heartbeat.unref();
    this.logger.log(`WebSocket ready on ${PATH}`);
  }

  onModuleDestroy(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.server?.off('upgrade', this.upgradeHandler);
    this.wss?.close();
  }

  // ── Publishing (called by the booking / dispatch services) ──

  /** A booking changed: tell both people involved and refresh the cached stage. */
  publishBooking(booking: Pick<Booking, 'id' | 'customerId' | 'expertId' | 'status'>): void {
    this.meta.delete(booking.id);
    const message: ServerMessage = { t: 'booking', bookingId: booking.id, status: booking.status };
    this.toUser(booking.customerId, message);
    if (booking.expertId) this.toUser(booking.expertId, message);
    this.toWatchers(booking.id, message);
    // Also a real push, so it arrives with the app in the background or closed.
    this.notifications.bookingChanged(booking);
    this.toUser(booking.customerId, { t: 'notif' });
    if (booking.expertId) this.toUser(booking.expertId, { t: 'notif' });
    if (!TRACKING_STATUSES.includes(booking.status)) {
      void this.redis.del(this.fixKey(booking.id)); // trip over: forget the last position
    }
  }

  /** New requests were offered to these experts: nudge their apps to fetch them now. */
  publishOffers(expertUserIds: string[]): void {
    for (const id of expertUserIds) this.toUser(id, { t: 'offers' });
    for (const id of expertUserIds) this.toUser(id, { t: 'notif' });
    this.notifications.offersCreated(expertUserIds);
  }

  /** A chat message was saved: show it at once on every device of both people. */
  publishChat(userIds: string[], message: ChatMessageView): void {
    for (const id of new Set(userIds)) this.toUser(id, { t: 'chat', bookingId: message.bookingId, message });
  }

  // ── Connection handling ─────────────────────────────────

  private onConnection(socket: WebSocket): void {
    const client: Client = {
      socket,
      expiresAt: 0,
      alive: true,
      watching: new Set(),
      lastLocAt: 0,
      reauthAsked: false,
    };
    const authTimer = setTimeout(() => {
      if (!client.user) socket.close(4401, 'auth timeout');
    }, AUTH_TIMEOUT_MS);

    socket.on('pong', () => (client.alive = true));
    socket.on('message', (raw) => {
      client.alive = true;
      void this.onMessage(client, raw).catch((error: Error) => {
        this.logger.warn(`ws message failed: ${error.message}`);
        this.send(client, { t: 'err', message: 'تعذر تنفيذ الطلب' });
      });
    });
    socket.on('close', () => {
      clearTimeout(authTimer);
      this.drop(client);
    });
    socket.on('error', () => socket.terminate());
  }

  private async onMessage(client: Client, raw: RawData): Promise<void> {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(raw.toString()) as Record<string, unknown>;
    } catch {
      return;
    }
    if (message.t === 'auth') return this.authenticate(client, message.token);
    if (!client.user) return client.socket.close(4401, 'unauthenticated');

    switch (message.t) {
      case 'sub':
        return this.subscribe(client, message.bookingId);
      case 'unsub':
        return this.unsubscribe(client, message.bookingId);
      case 'ping':
        return this.send(client, { t: 'pong' }); // lets the app notice a dead connection
      case 'loc':
        return this.onLocation(client, message);
      default:
        return;
    }
  }

  private async authenticate(client: Client, token: unknown): Promise<void> {
    if (typeof token !== 'string') return client.socket.close(4401, 'bad token');
    try {
      const claims = await this.jwt.verifyAsync<
        AuthUser & { typ?: string; ver?: number; exp?: number }
      >(token, {
        ...jwtVerifyDefaults,
        secret: this.config.get('jwt', { infer: true }).accessSecret,
      });
      if (claims.typ !== 'access' || typeof claims.ver !== 'number') throw new Error('bad claims');
      if (!(await this.sessions.isValid(claims.sub, claims.ver))) throw new Error('revoked');

      const first = !client.user;
      client.user = { sub: claims.sub, role: claims.role, phone: claims.phone };
      client.expiresAt = (claims.exp ?? 0) * 1000;
      client.reauthAsked = false;
      if (first) {
        this.register(client);
        this.send(client, { t: 'ready' });
      }
    } catch {
      client.socket.close(4401, 'invalid token');
    }
  }

  private register(client: Client): void {
    const id = client.user!.sub;
    const set = this.byUser.get(id) ?? new Set<Client>();
    this.byUser.set(id, set);
    set.add(client);
    // A user rarely needs more than a couple of live connections: drop the oldest extras.
    while (set.size > MAX_SOCKETS_PER_USER) {
      const oldest = set.values().next().value as Client;
      oldest.socket.close(4409, 'too many connections');
      this.drop(oldest);
    }
  }

  private drop(client: Client): void {
    if (client.user) {
      const set = this.byUser.get(client.user.sub);
      set?.delete(client);
      if (set?.size === 0) this.byUser.delete(client.user.sub);
    }
    for (const bookingId of client.watching) this.removeWatcher(bookingId, client);
    client.watching.clear();
  }

  // ── Watching a booking ──────────────────────────────────

  private async subscribe(client: Client, bookingId: unknown): Promise<void> {
    if (typeof bookingId !== 'string' || client.watching.size >= 5) return;
    const meta = await this.loadMeta(bookingId);
    const user = client.user!;
    const allowed =
      meta &&
      (meta.customerId === user.sub || meta.expertId === user.sub || user.role === UserRole.ADMIN);
    if (!meta || !allowed) return this.send(client, { t: 'err', message: 'الحجز غير موجود' });

    client.watching.add(bookingId);
    const set = this.watchers.get(bookingId) ?? new Set<Client>();
    this.watchers.set(bookingId, set);
    set.add(client);
    this.send(client, {
      t: 'snap',
      bookingId,
      status: meta.status,
      loc: await this.lastFix(bookingId),
    });
  }

  private unsubscribe(client: Client, bookingId: unknown): void {
    if (typeof bookingId !== 'string') return;
    client.watching.delete(bookingId);
    this.removeWatcher(bookingId, client);
  }

  private removeWatcher(bookingId: string, client: Client): void {
    const set = this.watchers.get(bookingId);
    set?.delete(client);
    if (set?.size === 0) this.watchers.delete(bookingId);
  }

  // ── Expert position ─────────────────────────────────────

  private async onLocation(client: Client, message: Record<string, unknown>): Promise<void> {
    const { bookingId, lat, lng, hdg, spd } = message;
    if (typeof bookingId !== 'string' || !this.isCoordinate(lat, lng)) return;

    const now = Date.now();
    if (now - client.lastLocAt < MIN_FIX_GAP_MS) return; // too fast: ignore
    client.lastLocAt = now;

    const everySec = await this.recordFix(client.user!.sub, bookingId, { lat, lng, hdg, spd });
    this.send(client, { t: 'ack', everySec });
  }

  // ── HTTP fallback (same rules as the socket) ─────────────

  /** Where this booking's expert is now, for an app that cannot keep a socket open. */
  async snapshot(
    user: AuthUser,
    bookingId: string,
  ): Promise<{ status: BookingStatus; loc: TrackPoint | null }> {
    const meta = await this.loadMeta(bookingId);
    if (
      !meta ||
      (meta.customerId !== user.sub && meta.expertId !== user.sub && user.role !== UserRole.ADMIN)
    ) {
      throw new NotFoundException('الحجز غير موجود');
    }
    if (user.sub === meta.customerId) this.polledAt.set(bookingId, Date.now());
    const loc = TRACKING_STATUSES.includes(meta.status) ? await this.lastFix(bookingId) : null;
    return { status: meta.status, loc };
  }

  /**
   * Saves the expert's position and relays it. Returns how many seconds the phone
   * should wait before the next one.
   */
  async recordFix(
    expertUserId: string,
    bookingId: string,
    fix: { lat: unknown; lng: unknown; hdg?: unknown; spd?: unknown },
  ): Promise<number> {
    const { lat, lng, hdg, spd } = fix;
    const now = Date.now();
    const meta = await this.loadMeta(bookingId);
    if (!meta || meta.expertId !== expertUserId || !TRACKING_STATUSES.includes(meta.status)) {
      this.logger.debug(`fix ignored for ${bookingId}: not tracking (${meta?.status ?? 'unknown'})`);
      return UNWATCHED_EVERY_SEC * 3; // not tracking: back off
    }

    const distKm =
      meta.lat !== null && meta.lng !== null
        ? haversineKm(lat as number, lng as number, meta.lat, meta.lng)
        : null;
    const point: TrackPoint = {
      lat: round(lat as number, 6),
      lng: round(lng as number, 6),
      ...(typeof hdg === 'number' && hdg >= 0 && hdg <= 360 ? { hdg: Math.round(hdg) } : {}),
      ...(typeof spd === 'number' && spd >= 0 && spd < 250 ? { spd: Math.round(spd) } : {}),
      distKm: distKm === null ? null : round(distKm, 2),
      etaMin:
        distKm === null
          ? null
          : meta.status === BookingStatus.ARRIVED
            ? 0
            : Math.max(1, Math.ceil(((distKm * ROAD_FACTOR) / CITY_SPEED_KMH) * 60)),
      at: now,
    };

    await this.redis.set(this.fixKey(bookingId), JSON.stringify(point), LAST_FIX_TTL_SECONDS);
    const watching = this.watchers.get(bookingId)?.size ?? 0;
    if (watching > 0) this.toWatchers(bookingId, { t: 'loc', bookingId, loc: point });
    // Nobody is looking → tell the phone to send much less often.
    const polled = now - (this.polledAt.get(bookingId) ?? 0) < POLL_WATCH_MS;
    return watching > 0 || polled ? WATCHED_EVERY_SEC : UNWATCHED_EVERY_SEC;
  }

  private async lastFix(bookingId: string): Promise<TrackPoint | null> {
    const raw = await this.redis.get(this.fixKey(bookingId));
    return raw ? (JSON.parse(raw) as TrackPoint) : null;
  }

  private async loadMeta(bookingId: string): Promise<TrackMeta | null> {
    const cached = this.meta.get(bookingId);
    if (cached && Date.now() - cached.loadedAt < META_TTL_MS) return cached;
    const booking = await this.bookings.findOne({
      where: { id: bookingId },
      select: {
        id: true,
        customerId: true,
        expertId: true,
        status: true,
        latitude: true,
        longitude: true,
      },
    });
    if (!booking) return null;
    const meta: TrackMeta = {
      expertId: booking.expertId,
      customerId: booking.customerId,
      status: booking.status,
      lat: booking.latitude,
      lng: booking.longitude,
      loadedAt: Date.now(),
    };
    this.meta.set(bookingId, meta);
    return meta;
  }

  // ── Plumbing ────────────────────────────────────────────

  private beat(): void {
    const now = Date.now();
    for (const set of this.byUser.values()) {
      for (const client of set) {
        if (!client.alive) {
          client.socket.terminate();
          continue;
        }
        client.alive = false;
        client.socket.ping();
        // Access tokens last minutes: ask the app for a fresh one, close if it never comes.
        if (client.expiresAt && now > client.expiresAt - 30_000 && !client.reauthAsked) {
          client.reauthAsked = true;
          this.send(client, { t: 'reauth' });
        } else if (client.expiresAt && now > client.expiresAt + 60_000) {
          client.socket.close(4401, 'token expired');
        }
      }
    }
    // Forget cached booking info nobody asked about recently.
    for (const [id, meta] of this.meta)
      if (now - meta.loadedAt > META_TTL_MS * 5) this.meta.delete(id);
    for (const [id, at] of this.polledAt)
      if (now - at > POLL_WATCH_MS) this.polledAt.delete(id);
  }

  private toUser(userId: string, message: ServerMessage): void {
    const set = this.byUser.get(userId);
    if (!set) return;
    const data = JSON.stringify(message);
    for (const client of set) this.sendRaw(client, data);
  }

  private toWatchers(bookingId: string, message: ServerMessage): void {
    const set = this.watchers.get(bookingId);
    if (!set) return;
    const data = JSON.stringify(message);
    for (const client of set) this.sendRaw(client, data);
  }

  private send(client: Client, message: ServerMessage): void {
    this.sendRaw(client, JSON.stringify(message));
  }

  private sendRaw(client: Client, data: string): void {
    if (client.socket.readyState === WebSocket.OPEN) client.socket.send(data);
  }

  private isCoordinate(lat: unknown, lng: unknown): boolean {
    return (
      typeof lat === 'number' &&
      typeof lng === 'number' &&
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180
    );
  }

  private fixKey(bookingId: string): string {
    return `track:${bookingId}`;
  }
}

const round = (value: number, digits: number): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};
