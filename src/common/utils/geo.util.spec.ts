import { haversineKm } from './geo.util';

describe('haversineKm', () => {
  it('is zero for the same point', () => {
    expect(haversineKm(33.3, 44.4, 33.3, 44.4)).toBeCloseTo(0, 5);
  });

  it('matches the known Baghdad → Hillah distance (~85 km)', () => {
    const km = haversineKm(33.3152, 44.3661, 32.4637, 44.4196);
    expect(km).toBeGreaterThan(90);
    expect(km).toBeLessThan(100);
  });

  it('is symmetric', () => {
    expect(haversineKm(33.3, 44.4, 33.4, 44.5)).toBeCloseTo(haversineKm(33.4, 44.5, 33.3, 44.4), 9);
  });
});
