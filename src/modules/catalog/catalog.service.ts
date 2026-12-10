import { Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { BookingStatus } from '../../common/enums';
import { Booking } from '../bookings/booking.entity';
import { RedisService } from '../../redis/redis.service';
import {
  CreateCategoryDto,
  CreateServiceDto,
  UpdateCategoryDto,
  UpdateServiceDto,
} from './dto/catalog-admin.dto';
import { ServiceCategory } from './service-category.entity';
import { Service } from './service.entity';

const CATALOG_CACHE_KEY = 'catalog:categories';
const CATALOG_CACHE_TTL = 10 * 60;
const OVERVIEW_CACHE_KEY = 'catalog:overview';
const OVERVIEW_CACHE_TTL = 5 * 60;

/** Public numbers shown on the customer home screen (real data, no names beyond a first name). */
export interface PublicOverview {
  completedBookings: number;
  ratingAverage: number | null;
  ratingCount: number;
  latestReview: { text: string; author: string } | null;
}

@Injectable()
export class CatalogService {
  constructor(
    @InjectRepository(ServiceCategory) private readonly categories: Repository<ServiceCategory>,
    @InjectRepository(Service) private readonly services: Repository<Service>,
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    private readonly redis: RedisService,
  ) {}

  /** Active categories with their active services — cached in Redis. */
  listCategories(): Promise<ServiceCategory[]> {
    return this.redis.remember(CATALOG_CACHE_KEY, CATALOG_CACHE_TTL, () =>
      this.categories
        .createQueryBuilder('c')
        .leftJoinAndSelect('c.services', 's', 's.isActive = true')
        .where('c.isActive = true')
        .orderBy('c.sortOrder', 'ASC')
        .addOrderBy('s.price', 'ASC')
        .getMany(),
    );
  }

  /** Completed orders, rating summary and the newest written review. Cached for 5 minutes. */
  overview(): Promise<PublicOverview> {
    return this.redis.remember(OVERVIEW_CACHE_KEY, OVERVIEW_CACHE_TTL, async () => {
      const completedBookings = await this.bookings.count({
        where: { status: BookingStatus.COMPLETED },
      });

      const stats = await this.bookings
        .createQueryBuilder('b')
        .select('AVG(b.rating)', 'avg')
        .addSelect('COUNT(b.rating)', 'count')
        .where('b.rating IS NOT NULL')
        .getRawOne<{ avg: string | null; count: string }>();
      const ratingCount = Number(stats?.count ?? 0);

      const latest = await this.bookings
        .createQueryBuilder('b')
        .innerJoinAndSelect('b.customer', 'c')
        .where('b.review IS NOT NULL')
        .andWhere("b.review <> ''")
        .andWhere('b.rating >= 4')
        .orderBy('b.updatedAt', 'DESC')
        .getOne();

      return {
        completedBookings,
        ratingAverage: stats?.avg ? Math.round(Number(stats.avg) * 10) / 10 : null,
        ratingCount,
        latestReview: latest?.review
          ? { text: latest.review, author: this.shortName(latest.customer.fullName, latest.area) }
          : null,
      };
    });
  }

  /** "رند علي" → "رند ع. · بغداد" so reviews never expose full names. */
  private shortName(fullName: string, area: string): string {
    const [first, last] = fullName.trim().split(/\s+/);
    return `${first}${last ? ` ${last[0]}.` : ''} · ${area}`;
  }

  async findService(id: string): Promise<Service> {
    const service = await this.services.findOne({
      where: { id, isActive: true, category: { isActive: true } },
      relations: { category: true },
    });
    if (!service) throw new NotFoundException('الخدمة غير متوفرة');
    return service;
  }

  // ── Admin ──────────────────────────────────────────────

  /** Everything, including disabled categories and services (not cached). */
  listAllForAdmin(): Promise<ServiceCategory[]> {
    return this.categories
      .createQueryBuilder('c')
      .leftJoinAndSelect('c.services', 's')
      .orderBy('c.sortOrder', 'ASC')
      .addOrderBy('c.createdAt', 'ASC')
      .addOrderBy('s.price', 'ASC')
      .getMany();
  }

  async createCategory(dto: CreateCategoryDto): Promise<ServiceCategory> {
    const last = await this.categories
      .createQueryBuilder('c')
      .select('MAX(c.sortOrder)', 'max')
      .getRawOne<{ max: number | null }>();
    const category = await this.categories.save(
      this.categories.create({
        name: dto.name,
        slug: `c-${randomBytes(5).toString('hex')}`,
        icon: dto.icon || 'auto_awesome',
        sortOrder: dto.sortOrder ?? (last?.max ?? 0) + 1,
      }),
    );
    await this.invalidateCache();
    return category;
  }

  async updateCategory(id: string, dto: UpdateCategoryDto): Promise<ServiceCategory> {
    const category = await this.categories.findOne({ where: { id } });
    if (!category) throw new NotFoundException('الاختصاص غير موجود');
    Object.assign(category, dto);
    const saved = await this.categories.save(category);
    await this.invalidateCache();
    return saved;
  }

  async createService(dto: CreateServiceDto): Promise<Service> {
    const category = await this.categories.findOne({ where: { id: dto.categoryId } });
    if (!category) throw new NotFoundException('الاختصاص غير موجود');
    const service = await this.services.save(
      this.services.create({
        categoryId: dto.categoryId,
        name: dto.name,
        description: dto.description ?? '',
        price: dto.price,
        durationMinutes: dto.durationMinutes ?? 60,
      }),
    );
    await this.invalidateCache();
    return service;
  }

  async updateService(id: string, dto: UpdateServiceDto): Promise<Service> {
    const service = await this.services.findOne({ where: { id } });
    if (!service) throw new NotFoundException('الخدمة غير موجودة');
    if (dto.categoryId && dto.categoryId !== service.categoryId) {
      if (!(await this.categories.exists({ where: { id: dto.categoryId } }))) {
        throw new NotFoundException('الاختصاص غير موجود');
      }
    }
    Object.assign(service, dto);
    const saved = await this.services.save(service);
    await this.invalidateCache();
    return saved;
  }

  async invalidateCache(): Promise<void> {
    await this.redis.del(CATALOG_CACHE_KEY);
  }
}
