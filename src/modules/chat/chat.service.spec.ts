import { ForbiddenException, NotFoundException } from '@nestjs/common';

import { BookingStatus, UserRole } from '../../common/enums';
import { ChatService } from './chat.service';

const customer = { sub: 'c1', role: UserRole.CUSTOMER, phone: '1' };
const expert = { sub: 'e1', role: UserRole.EXPERT, phone: '2' };
const stranger = { sub: 'x1', role: UserRole.CUSTOMER, phone: '3' };

function setup(status: BookingStatus, opts: { expertId?: string | null; recent?: number; total?: number } = {}) {
  const booking = {
    id: 'b1',
    customerId: 'c1',
    expertId: opts.expertId === undefined ? 'e1' : opts.expertId,
    status,
    customer: { fullName: 'سارة' },
    expert: { fullName: 'نور' },
  };
  const rows = [{ id: 'm2', bookingId: 'b1', senderId: 'e1', body: 'وصلت', createdAt: new Date(2) }, { id: 'm1', bookingId: 'b1', senderId: 'c1', body: 'هلا', createdAt: new Date(1) }];
  const messages = {
    find: jest.fn().mockResolvedValue(rows),
    count: jest.fn().mockImplementation(({ where }: { where: Record<string, unknown> }) =>
      Promise.resolve('senderId' in where ? (opts.recent ?? 0) : (opts.total ?? 0)),
    ),
    create: jest.fn((v: object) => v),
    save: jest.fn((v: object) => Promise.resolve({ id: 'new', createdAt: new Date(3), ...v })),
  };
  const bookings = { findOne: jest.fn().mockResolvedValue(booking) };
  const realtime = { publishChat: jest.fn() };
  const notifications = { chatMessage: jest.fn() };
  const readsExecute = jest.fn().mockResolvedValue(undefined);
  const readChain = { insert: () => readChain, values: () => readChain, orUpdate: () => readChain, execute: readsExecute };
  const reads = { createQueryBuilder: () => readChain };
  const service = new ChatService(messages as never, bookings as never, reads as never, realtime as never, notifications as never);
  return { service, messages, realtime, notifications, readsExecute };
}

describe('ChatService', () => {
  it('lists the history oldest first while the booking is active', async () => {
    const { service } = setup(BookingStatus.ON_THE_WAY);
    const chat = await service.list(customer, 'b1');
    expect(chat.open).toBe(true);
    expect(chat.messages.map((m) => m.id)).toEqual(['m1', 'm2']);
  });

  it.each([BookingStatus.COMPLETED, BookingStatus.CANCELLED, BookingStatus.REJECTED, BookingStatus.PENDING])(
    'is closed (and shows nothing) when the booking is %s',
    async (status) => {
      const { service, messages } = setup(status);
      expect(await service.list(customer, 'b1')).toEqual({ open: false, messages: [] });
      expect(messages.find).not.toHaveBeenCalled();
      await expect(service.send(customer, 'b1', 'hi')).rejects.toBeInstanceOf(ForbiddenException);
    },
  );

  it('is closed while no expert is assigned', async () => {
    const { service } = setup(BookingStatus.CONFIRMED, { expertId: null });
    expect((await service.list(customer, 'b1')).open).toBe(false);
  });

  it('hides the booking from anyone who is not in it', async () => {
    const { service } = setup(BookingStatus.CONFIRMED);
    await expect(service.list(stranger, 'b1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.send(stranger, 'b1', 'hi')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('sends to both people and pushes the other one', async () => {
    const { service, realtime, notifications } = setup(BookingStatus.CONFIRMED);
    const sent = await service.send(customer, 'b1', '  وين وصلتي؟  ');
    expect(sent.body).toBe('وين وصلتي؟');
    expect(realtime.publishChat).toHaveBeenCalledWith(['c1', 'e1'], expect.objectContaining({ id: 'new' }));
    expect(notifications.chatMessage).toHaveBeenCalledWith('e1', 'سارة', 'وين وصلتي؟', 'b1');
  });

  it('pushes the customer when the expert writes', async () => {
    const { service, notifications } = setup(BookingStatus.ARRIVED);
    await service.send(expert, 'b1', 'أنا عند الباب');
    expect(notifications.chatMessage).toHaveBeenCalledWith('c1', 'نور', 'أنا عند الباب', 'b1');
  });

  it('refuses empty text, floods and a full conversation', async () => {
    await expect(setup(BookingStatus.CONFIRMED).service.send(customer, 'b1', '   ')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(setup(BookingStatus.CONFIRMED, { recent: 20 }).service.send(customer, 'b1', 'x')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(setup(BookingStatus.CONFIRMED, { total: 500 }).service.send(customer, 'b1', 'x')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('marks the chat read when it is opened and when I write', async () => {
    const opened = setup(BookingStatus.CONFIRMED);
    await opened.service.list(customer, 'b1');
    expect(opened.readsExecute).toHaveBeenCalledTimes(1);
    const wrote = setup(BookingStatus.CONFIRMED);
    await wrote.service.send(customer, 'b1', 'مرحبا');
    expect(wrote.readsExecute).toHaveBeenCalledTimes(1);
  });

  it('does not mark a closed chat or a stranger as read', async () => {
    const closed = setup(BookingStatus.COMPLETED);
    await closed.service.list(customer, 'b1');
    expect(closed.readsExecute).not.toHaveBeenCalled();
    await expect(setup(BookingStatus.CONFIRMED).service.markRead(stranger, 'b1')).rejects.toBeInstanceOf(NotFoundException);
  });
});
