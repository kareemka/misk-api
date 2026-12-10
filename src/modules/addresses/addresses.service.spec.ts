import { BadRequestException } from '@nestjs/common';

import { AddressesService, MAX_ADDRESSES } from './addresses.service';
import { UserAddress } from './user-address.entity';

/** In-memory stand-in for the repository, enough for the rules under test. */
function setup(initial: Partial<UserAddress>[] = []) {
  let rows = initial.map((r, i) => ({ createdAt: new Date(2026, 0, i + 1), ...r })) as UserAddress[];
  const repo = {
    count: ({ where }: { where: { userId: string } }) =>
      Promise.resolve(rows.filter((r) => r.userId === where.userId).length),
    create: (v: Partial<UserAddress>) => v as UserAddress,
    save: (v: UserAddress) => {
      rows.push({ ...v, id: `a${rows.length + 1}`, createdAt: new Date() } as UserAddress);
      return Promise.resolve(rows[rows.length - 1]);
    },
    find: () => Promise.resolve(rows),
    findOne: ({ where }: { where: { id?: string; userId: string } }) =>
      Promise.resolve(
        rows
          .filter((r) => r.userId === where.userId && (!where.id || r.id === where.id))
          .sort((a, b) => +b.createdAt - +a.createdAt)[0] ?? null,
      ),
    update: (where: Partial<UserAddress>, patch: Partial<UserAddress>) => {
      rows.filter((r) => Object.entries(where).every(([k, v]) => (r as never)[k] === v)).forEach((r) => Object.assign(r, patch));
      return Promise.resolve();
    },
    delete: (where: Partial<UserAddress>) => {
      rows = rows.filter((r) => !Object.entries(where).every(([k, v]) => (r as never)[k] === v));
      return Promise.resolve();
    },
  };
  const dataSource = {
    transaction: (fn: (m: unknown) => unknown) => fn({ getRepository: () => repo }),
  };
  const geo = { assertInside: jest.fn().mockResolvedValue(undefined) };
  const service = new AddressesService(repo as never, dataSource as never, geo as never);
  return { service, rows: () => rows };
}

const dto = {
  label: 'البيت',
  governorate: 'بغداد',
  area: 'الكرادة',
  address: 'شارع ١٢',
  latitude: 33.3,
  longitude: 44.4,
};

describe('AddressesService', () => {
  it('makes the first address the default and later ones not', async () => {
    const { service } = setup();
    expect((await service.create('u1', dto)).isDefault).toBe(true);
    expect((await service.create('u1', dto)).isDefault).toBe(false);
  });

  it('refuses more than the maximum', async () => {
    const { service } = setup(
      Array.from({ length: MAX_ADDRESSES }, (_, i) => ({ id: `x${i}`, userId: 'u1', isDefault: i === 0 })),
    );
    await expect(service.create('u1', dto)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('keeps exactly one default when switching', async () => {
    const { service, rows } = setup([
      { id: 'a', userId: 'u1', isDefault: true },
      { id: 'b', userId: 'u1', isDefault: false },
    ]);
    await service.makeDefault('u1', 'b');
    expect(rows().filter((r) => r.isDefault).map((r) => r.id)).toEqual(['b']);
  });

  it('promotes another address when the default is deleted', async () => {
    const { service, rows } = setup([
      { id: 'a', userId: 'u1', isDefault: true },
      { id: 'b', userId: 'u1', isDefault: false },
    ]);
    await service.remove('u1', 'a');
    expect(rows().map((r) => [r.id, r.isDefault])).toEqual([['b', true]]);
  });

  it('never touches another user\'s address', async () => {
    const { service } = setup([{ id: 'a', userId: 'u2', isDefault: true }]);
    await expect(service.remove('u1', 'a')).rejects.toThrow('العنوان غير موجود');
  });
});
