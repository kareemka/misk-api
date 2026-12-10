import { NotificationCentreService } from './notification-centre.service';

describe('NotificationCentreService', () => {
  const rows = {
    insert: jest.fn().mockResolvedValue(undefined),
    find: jest.fn().mockResolvedValue([]),
    delete: jest.fn(),
    update: jest.fn().mockResolvedValue(undefined),
    count: jest.fn().mockResolvedValue(3),
    findAndCount: jest.fn(),
  };
  const admins = { find: jest.fn() };
  const service = new NotificationCentreService(rows as never, admins as never);

  beforeEach(() => jest.clearAllMocks());

  it('stores one line per distinct recipient and cuts long text', async () => {
    await service.add(['a', 'a', 'b'], 'booking', { title: 'x'.repeat(200), body: 'y'.repeat(400) });
    const inserted = rows.insert.mock.calls[0][0] as { userId: string; title: string; body: string }[];
    expect(inserted.map((r) => r.userId)).toEqual(['a', 'b']);
    expect(inserted[0].title).toHaveLength(120);
    expect(inserted[0].body).toHaveLength(300);
  });

  it('stores nothing without recipients', async () => {
    await service.add([], 'booking', { title: 't', body: 'b' });
    expect(rows.insert).not.toHaveBeenCalled();
  });

  it('lists only the caller\'s unread lines when asked', async () => {
    rows.findAndCount.mockResolvedValue([[], 0]);
    await service.list('u1', { page: 1, limit: 20, skip: 0, unreadOnly: true } as never);
    const where = rows.findAndCount.mock.calls[0][0].where as { userId: string; readAt?: unknown };
    expect(where.userId).toBe('u1');
    expect(where.readAt).toBeDefined();
  });

  it('marks as read only the caller\'s own line', async () => {
    await service.markRead('u1', 'n1');
    expect(rows.update.mock.calls[0][0]).toMatchObject({ id: 'n1', userId: 'u1' });
  });

  it('lists active admin ids', async () => {
    admins.find.mockResolvedValue([{ id: 'ad1' }, { id: 'ad2' }]);
    await expect(service.adminIds()).resolves.toEqual(['ad1', 'ad2']);
  });
});
