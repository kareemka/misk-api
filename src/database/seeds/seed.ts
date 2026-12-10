import { Logger } from '@nestjs/common';

import { hashPassword } from '../../common/utils/password.util';
import { normalizeIraqiPhone } from '../../common/utils/phone.util';
import { Admin } from '../../modules/admins/admin.entity';
import { MIN_PASSWORD_LENGTH } from '../../modules/admins/admins.service';
import { ServiceCategory } from '../../modules/catalog/service-category.entity';
import { Service } from '../../modules/catalog/service.entity';
import dataSource from '../data-source';

/** Idempotent seed: service catalog + the first admin account. Run with `npm run seed`. */
const CATALOG: {
  name: string;
  slug: string;
  icon: string;
  services: { name: string; description: string; price: number; durationMinutes: number }[];
}[] = [
  {
    name: 'شيرة',
    slug: 'waxing',
    icon: 'water_drop',
    services: [
      {
        name: 'شيرة يدين',
        description: 'إزالة الشعر لليدين كاملة',
        price: 18000,
        durationMinutes: 45,
      },
      {
        name: 'شيرة رجلين',
        description: 'إزالة الشعر للرجلين كاملة',
        price: 22000,
        durationMinutes: 60,
      },
      {
        name: 'شيرة جسم كامل',
        description: 'جلسة كاملة للجسم',
        price: 34000,
        durationMinutes: 120,
      },
    ],
  },
  {
    name: 'حفافة',
    slug: 'threading',
    icon: 'auto_awesome',
    services: [
      { name: 'حفافة وجه', description: 'تنظيف الوجه بالخيط', price: 12000, durationMinutes: 30 },
      { name: 'تحديد حواجب', description: 'رسم وتحديد الحواجب', price: 8000, durationMinutes: 20 },
    ],
  },
  {
    name: 'ميش',
    slug: 'highlights',
    icon: 'waves',
    services: [
      {
        name: 'ميش كامل',
        description: 'ميش لكامل الشعر مع العناية',
        price: 75000,
        durationMinutes: 180,
      },
      { name: 'بالياج', description: 'تقنية بالياج طبيعية', price: 90000, durationMinutes: 210 },
    ],
  },
  {
    name: 'صبغ',
    slug: 'coloring',
    icon: 'palette',
    services: [
      { name: 'صبغ جذور', description: 'صبغ الجذور فقط', price: 30000, durationMinutes: 75 },
      { name: 'صبغ كامل', description: 'صبغ لكامل الشعر', price: 50000, durationMinutes: 120 },
    ],
  },
  {
    name: 'مكياج',
    slug: 'makeup',
    icon: 'brush',
    services: [
      {
        name: 'مكياج ناعم',
        description: 'مكياج يومي أو للمناسبات البسيطة',
        price: 25000,
        durationMinutes: 45,
      },
      {
        name: 'مكياج سهرة',
        description: 'مكياج كامل للسهرات والحفلات',
        price: 40000,
        durationMinutes: 75,
      },
      {
        name: 'مكياج عروس',
        description: 'مكياج عروس مع تجربة مسبقة',
        price: 150000,
        durationMinutes: 150,
      },
    ],
  },
  {
    name: 'تسريحة',
    slug: 'hairstyling',
    icon: 'content_cut',
    services: [
      { name: 'سشوار', description: 'سشوار وتصفيف', price: 15000, durationMinutes: 45 },
      { name: 'تسريحة', description: 'تسريحة للمناسبات', price: 22000, durationMinutes: 60 },
      {
        name: 'تسريحة عروس',
        description: 'تسريحة عروس مع الإكسسوارات',
        price: 60000,
        durationMinutes: 120,
      },
    ],
  },
];

async function seed(): Promise<void> {
  const logger = new Logger('Seed');
  await dataSource.initialize();
  if (process.env.DB_SYNCHRONIZE === 'true') await dataSource.synchronize();

  await dataSource.transaction(async (manager) => {
    const categories = manager.getRepository(ServiceCategory);
    const services = manager.getRepository(Service);

    for (const [index, item] of CATALOG.entries()) {
      let category = await categories.findOne({ where: { slug: item.slug } });
      category ??= await categories.save(
        categories.create({ name: item.name, slug: item.slug, icon: item.icon, sortOrder: index }),
      );
      for (const service of item.services) {
        const exists = await services.exists({
          where: { categoryId: category.id, name: service.name },
        });
        if (!exists) await services.save(services.create({ ...service, categoryId: category.id }));
      }
    }
    logger.log(`Catalog ready (${CATALOG.length} categories)`);

    const adminPhone = normalizeIraqiPhone(process.env.ADMIN_PHONE ?? '');
    const adminPassword = process.env.ADMIN_PASSWORD ?? '';
    if (adminPhone && adminPassword.length >= MIN_PASSWORD_LENGTH) {
      const admins = manager.getRepository(Admin);
      if (!(await admins.exists({ where: { phone: adminPhone } }))) {
        await admins.save(
          admins.create({
            phone: adminPhone,
            fullName: process.env.ADMIN_NAME ?? 'Admin',
            passwordHash: await hashPassword(adminPassword),
          }),
        );
        logger.log(`Admin created: ${adminPhone}`);
      } else {
        logger.log('Admin already exists (use `npm run admin:create` to reset the password)');
      }
    } else {
      logger.warn(`ADMIN_PHONE / ADMIN_PASSWORD (min ${MIN_PASSWORD_LENGTH} chars) not set: no admin created`);
    }
  });

  await dataSource.destroy();
}

seed().catch((error: unknown) => {
  // eslint-disable-next-line no-console
  console.error(error);
  process.exit(1);
});
