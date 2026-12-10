import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';

import { paginate, Paginated, PaginationQueryDto } from '../../common/dto/pagination.dto';
import { ServiceCategory } from '../catalog/service-category.entity';
import { Service } from '../catalog/service.entity';
import { FavoriteService } from './favorite.entity';

export const MAX_FAVORITES = 100;

/** What the app needs to show and book a saved service. */
export interface FavoriteServiceView {
  id: string;
  name: string;
  description: string;
  price: number;
  durationMinutes: number;
  category: { name: string } | null;
}

@Injectable()
export class FavoritesService {
  constructor(
    @InjectRepository(FavoriteService) private readonly favorites: Repository<FavoriteService>,
    @InjectRepository(Service) private readonly services: Repository<Service>,
  ) {}

  /**
   * The customer's favourites that can still be booked: the service and its
   * category are active. A service that is switched off (or removed) simply
   * drops out of the list and comes back by itself if it is switched on again.
   */
  private bookable(userId: string) {
    return this.favorites
      .createQueryBuilder('f')
      .innerJoin(Service, 's', 's.id = f.serviceId AND s.isActive = true')
      .innerJoin(ServiceCategory, 'c', 'c.id = s.categoryId AND c.isActive = true')
      .where('f.userId = :userId', { userId });
  }

  /** Ids only: the app keeps them to colour the hearts on service cards. */
  async ids(userId: string): Promise<string[]> {
    const rows = await this.bookable(userId).getMany();
    return rows.map((r) => r.serviceId);
  }

  /** Saved services that are still offered, newest favourite first. */
  async list(userId: string, query: PaginationQueryDto): Promise<Paginated<FavoriteServiceView>> {
    const [favs, total] = await this.bookable(userId)
      .orderBy('f.createdAt', 'DESC')
      .skip(query.skip)
      .take(query.limit)
      .getManyAndCount();
    const ids = favs.map((f) => f.serviceId);
    const found = ids.length
      ? await this.services.find({ where: { id: In(ids) }, relations: { category: true } })
      : [];
    const byId = new Map(found.map((s) => [s.id, s]));
    const items = ids
      .map((id) => byId.get(id))
      .filter((s): s is Service => !!s)
      .map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        price: s.price,
        durationMinutes: s.durationMinutes,
        category: s.category ? { name: s.category.name } : null,
      }));
    return paginate(items, total, query);
  }

  /** Idempotent: adding twice keeps one row. */
  async add(userId: string, serviceId: string): Promise<void> {
    const service = await this.services.findOne({
      where: { id: serviceId, isActive: true, category: { isActive: true } },
      select: { id: true },
    });
    if (!service) throw new NotFoundException('الخدمة غير موجودة');
    if (await this.favorites.exists({ where: { userId, serviceId } })) return;
    if ((await this.bookable(userId).getCount()) >= MAX_FAVORITES) {
      throw new BadRequestException(`وصلتي للحد الأقصى (${MAX_FAVORITES}) من المفضلة`);
    }
    await this.favorites
      .createQueryBuilder()
      .insert()
      .values({ userId, serviceId })
      .orIgnore() // two taps at once: the unique index keeps one
      .execute();
  }

  /** Idempotent: removing something that is not there is fine. */
  async remove(userId: string, serviceId: string): Promise<void> {
    await this.favorites.delete({ userId, serviceId });
  }
}
