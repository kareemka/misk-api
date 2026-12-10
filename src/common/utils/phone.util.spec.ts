import { normalizeIraqiPhone } from './phone.util';

describe('normalizeIraqiPhone', () => {
  it.each([
    ['07701234567', '+9647701234567'],
    ['7701234567', '+9647701234567'],
    ['+964 770 123 4567', '+9647701234567'],
    ['009647701234567', '+9647701234567'],
    ['٠٧٧٠١٢٣٤٥٦٧', '+9647701234567'],
  ])('normalises %s', (input, expected) => {
    expect(normalizeIraqiPhone(input)).toBe(expected);
  });

  it.each(['0612345678', '077012345', '12345', ''])('rejects %s', (input) => {
    expect(normalizeIraqiPhone(input)).toBeNull();
  });
});
