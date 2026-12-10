import { createServer, Server } from 'http';
import { AddressInfo } from 'net';
import { JwtService } from '@nestjs/jwt';
import WebSocket from 'ws';

import { BookingStatus, UserRole } from '../../common/enums';
import { jwtSignDefaults } from '../../security/jwt.constants';
import { RealtimeService } from './realtime.service';

const SECRET = 'test-secret-test-secret-test-secret';

/** Real WebSocket server + real clients; only the database, Redis and push are faked. */
describe('RealtimeService', () => {
  let http: Server;
  let service: RealtimeService;
  let url: string;
  const jwt = new JwtService({ secret: SECRET });
  const sockets: WebSocket[] = [];
  const booking = {
    id: 'b1',
    customerId: 'c1',
    expertId: 'e1',
    status: BookingStatus.ON_THE_WAY,
    latitude: 33.3,
    longitude: 44.4,
  };
  const store = new Map<string, string>();

  beforeAll(async () => {
    process.env.NODE_ENV = 'development';
    http = createServer();
    await new Promise<void>((r) => http.listen(0, r));
    url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`;
    service = new RealtimeService(
      { findOne: () => Promise.resolve({ ...booking }) } as never,
      { httpAdapter: { getHttpServer: () => http } } as never,
      jwt,
      { isValid: () => Promise.resolve(true) } as never,
      {
        set: (k: string, v: string) => Promise.resolve(void store.set(k, v)),
        get: (k: string) => Promise.resolve(store.get(k) ?? null),
        del: (k: string) => Promise.resolve(void store.delete(k)),
      } as never,
      { get: () => ({ accessSecret: SECRET }) } as never,
      { bookingChanged: jest.fn(), offersCreated: jest.fn() } as never,
    );
    service.onApplicationBootstrap();
  });

  afterAll(async () => {
    sockets.forEach((s) => s.terminate());
    service.onModuleDestroy();
    await new Promise((r) => http.close(r));
    process.env.NODE_ENV = 'test';
  });

  async function connect(sub: string, role: UserRole) {
    const token = await jwt.signAsync(
      { sub, role, phone: '0', typ: 'access', ver: 1 },
      { ...jwtSignDefaults, expiresIn: '10m' },
    );
    const ws = new WebSocket(url);
    sockets.push(ws);
    const inbox: Record<string, unknown>[] = [];
    ws.on('message', (d) => inbox.push(JSON.parse(d.toString()) as Record<string, unknown>));
    await new Promise((r) => ws.on('open', r));
    ws.send(JSON.stringify({ t: 'auth', token }));
    const waitFor = async (t: string) => {
      for (let i = 0; i < 60; i++) {
        const found = inbox.find((m) => m.t === t);
        if (found) return found;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error(`no "${t}" message; got ${JSON.stringify(inbox)}`);
    };
    await waitFor('ready');
    return { ws, inbox, waitFor };
  }

  it('relays the expert position to the watching customer and pushes status changes', async () => {
    const customer = await connect('c1', UserRole.CUSTOMER);
    const expert = await connect('e1', UserRole.EXPERT);

    customer.ws.send(JSON.stringify({ t: 'sub', bookingId: 'b1' }));
    await customer.waitFor('snap');

    expert.ws.send(JSON.stringify({ t: 'loc', bookingId: 'b1', lat: 33.31, lng: 44.41 }));
    const loc = (await customer.waitFor('loc')) as { loc: { lat: number; distKm: number } };
    expect(loc.loc.lat).toBeCloseTo(33.31);
    expect(loc.loc.distKm).toBeGreaterThan(0);

    service.publishBooking({ ...booking, status: BookingStatus.ARRIVED });
    const pushed = await customer.waitFor('booking');
    expect(pushed).toMatchObject({ bookingId: 'b1', status: BookingStatus.ARRIVED });
  });

  it('serves the same position over HTTP, only to the people on the booking', async () => {
    const customer = { sub: 'c1', role: UserRole.CUSTOMER } as never;

    // The customer is polling, so the expert is asked to keep sending often.
    await service.snapshot(customer, 'b1');
    expect(await service.recordFix('e1', 'b1', { lat: 33.32, lng: 44.42 })).toBe(5);
    const snap = await service.snapshot(customer, 'b1');
    expect(snap.loc?.lat).toBeCloseTo(33.32);

    // Someone else's fix is ignored, and a stranger cannot read it.
    await service.recordFix('e2', 'b1', { lat: 1, lng: 1 });
    expect((await service.snapshot(customer, 'b1')).loc?.lat).toBeCloseTo(33.32);
    await expect(
      service.snapshot({ sub: 'x', role: UserRole.CUSTOMER } as never, 'b1'),
    ).rejects.toThrow();
  });
});
