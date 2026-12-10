import { hashPassword, verifyPassword } from './password.util';

describe('password util', () => {
  it('accepts the right password and rejects others', async () => {
    const hash = await hashPassword('كلمة-سر-قوية-123');
    expect(await verifyPassword('كلمة-سر-قوية-123', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });

  it('salts every hash differently', async () => {
    expect(await hashPassword('same-password')).not.toBe(await hashPassword('same-password'));
  });

  it('rejects malformed stored hashes', async () => {
    expect(await verifyPassword('x', 'plain')).toBe(false);
  });
});
