import { hasEnoughBalance, requiredBalance } from './wallet.util';

describe('wallet rule', () => {
  it('needs 20% of the service price', () => {
    expect(requiredBalance(50_000, 20)).toBe(10_000);
    expect(requiredBalance(33_333, 20)).toBe(6_667); // rounded up
  });

  it('accepts exactly the minimum and anything above it', () => {
    expect(hasEnoughBalance(10_000, 50_000, 20)).toBe(true);
    expect(hasEnoughBalance(25_000, 50_000, 20)).toBe(true);
  });

  it('refuses an empty or too small wallet', () => {
    expect(hasEnoughBalance(0, 50_000, 20)).toBe(false);
    expect(hasEnoughBalance(9_999, 50_000, 20)).toBe(false);
  });
});
