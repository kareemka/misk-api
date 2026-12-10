import { WalletService } from './wallet.service';

describe('WalletService.chargeCommission', () => {
  const service = new WalletService(
    null as never,
    null as never,
    null as never,
    null as never,
    { get: () => ({ minPercent: 20, commissionPercent: 20 }) } as never,
  );

  function fakeManager(walletBalance: number) {
    const builder = {
      setLock: () => builder,
      where: () => builder,
      getOne: async () => ({ id: 'p1', walletBalance }),
    };
    return {
      getRepository: () => ({ createQueryBuilder: () => builder }),
      update: jest.fn(),
      create: (_: unknown, row: unknown) => row,
      save: jest.fn(),
    };
  }

  const booking = { id: 'b1', code: 'MK-1', price: 35000 };

  it('takes 20% of the price and writes the ledger row', async () => {
    const manager = fakeManager(10000);
    const result = await service.chargeCommission(manager as never, booking, 'u1');
    expect(result).toEqual({ amount: 7000, balance: 3000 });
    expect(manager.update).toHaveBeenCalledWith(expect.anything(), { id: 'p1' }, { walletBalance: 3000 });
    expect(manager.save).toHaveBeenCalledWith(
      expect.objectContaining({ amount: -7000, balanceAfter: 3000, reference: 'commission:b1' }),
    );
  });

  it('records a debt when the balance is too small', async () => {
    const result = await service.chargeCommission(fakeManager(1000) as never, booking, 'u1');
    expect(result).toEqual({ amount: 7000, balance: -6000 });
  });
});
