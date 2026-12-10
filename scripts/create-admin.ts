/**
 * Creates a dashboard admin, or resets the password of an existing one:
 *   npm run admin:create -- 07700000000 "اسم المديرة" "كلمة-السر"
 * (Signing in with a changed password ends the admin's old sessions.)
 */
import 'dotenv/config';
import { MIN_PASSWORD_LENGTH } from '../src/common/password-policy';
import { hashPassword } from '../src/common/utils/password.util';
import { normalizeIraqiPhone } from '../src/common/utils/phone.util';
import dataSource from '../src/database/data-source';
import { Admin } from '../src/modules/admins/admin.entity';

async function main(): Promise<void> {
  const [rawPhone, fullName, password] = process.argv.slice(2);
  const phone = normalizeIraqiPhone(rawPhone ?? '');
  if (!phone || !fullName || !password) {
    console.error('الاستخدام: npm run admin:create -- <الهاتف> "<الاسم>" "<الرمز>"');
    process.exit(1);
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    console.error(`❌ الرمز يجب أن لا يقل عن ${MIN_PASSWORD_LENGTH} أحرف`);
    process.exit(1);
  }

  await dataSource.initialize();
  if (process.env.DB_SYNCHRONIZE === 'true') await dataSource.synchronize();
  const admins = dataSource.getRepository(Admin);
  const passwordHash = await hashPassword(password);

  const existing = await admins.findOne({ where: { phone } });
  if (existing) {
    Object.assign(existing, { fullName, passwordHash, isActive: true, tokenVersion: existing.tokenVersion + 1 });
    await admins.save(existing);
    console.log(`✅ تم تحديث الأدمن ${phone}`);
  } else {
    await admins.save(admins.create({ phone, fullName, passwordHash }));
    console.log(`✅ تم إنشاء الأدمن ${phone}`);
  }
  await dataSource.destroy();
}

void main();
