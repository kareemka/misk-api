/** Smallest wallet balance (IQD) that lets an expert receive a service of this price. */
export function requiredBalance(price: number, minPercent: number): number {
  return Math.ceil((price * minPercent) / 100);
}

export function hasEnoughBalance(balance: number, price: number, minPercent: number): boolean {
  return balance >= requiredBalance(price, minPercent);
}
