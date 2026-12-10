import { BadRequestException, NotFoundException } from '@nestjs/common';

import { FavoritesService, MAX_FAVORITES } from './favorites.service';

function setup(opts: { serviceExists?: boolean; already?: boolean; count?: number } = {}) {
  const execute = jest.fn().mockResolvedValue(undefined);
  const insertChain = { insert: () => insertChain, values: () => insertChain, orIgnore: () => insertChain, execute };
  const chain = { innerJoin: () => chain, where: () => chain, getCount: jest.fn().mockResolvedValue(opts.count ?? 0) };
  const favorites = {
    exists: jest.fn().mockResolvedValue(opts.already ?? false),
    createQueryBuilder: () => ({ ...insertChain, innerJoin: () => chain, where: () => chain }),
    delete: jest.fn().mockResolvedValue(undefined),
  };
  const services = {
    findOne: jest.fn().mockResolvedValue(opts.serviceExists === false ? null : { id: 's1' }),
  };
  const service = new FavoritesService(favorites as never, services as never);
  return { service, favorites, execute };
}

describe('FavoritesService', () => {
  it('adds an active service', async () => {
    const { service, execute } = setup();
    await service.add('u1', 's1');
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('does nothing when it is already a favourite', async () => {
    const { service, execute } = setup({ already: true });
    await service.add('u1', 's1');
    expect(execute).not.toHaveBeenCalled();
  });

  it('refuses services that are missing or inactive', async () => {
    const { service } = setup({ serviceExists: false });
    await expect(service.add('u1', 's1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('stops at the maximum', async () => {
    const { service } = setup({ count: MAX_FAVORITES });
    await expect(service.add('u1', 's1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('removes only the caller\'s own row', async () => {
    const { service, favorites } = setup();
    await service.remove('u1', 's1');
    expect(favorites.delete).toHaveBeenCalledWith({ userId: 'u1', serviceId: 's1' });
  });
});
