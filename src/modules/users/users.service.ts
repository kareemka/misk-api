import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, EntityManager, Repository } from 'typeorm';

import { paginate, Paginated } from '../../common/dto/pagination.dto';
import { UserRole, UserStatus } from '../../common/enums';
import { escapeLike, phonePattern } from '../../common/utils/sql.util';
import { GeoService } from '../geo/geo.service';
import { SessionService } from '../../security/session.service';
import { AdminCustomerView, AdminUsersQueryDto } from './dto/admin-users.dto';
import { UpdateMeDto } from './dto/update-me.dto';
import { User } from './user.entity';

export interface CreateUserInput {
  phone: string;
  fullName: string;
  role: UserRole;
  governorate?: string | null;
  area?: string | null;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  birthDate?: string | null;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly sessions: SessionService,
    private readonly geo: GeoService,
  ) {}

  findByPhone(phone: string): Promise<User | null> {
    return this.users.findOne({ where: { phone } });
  }

  async findById(id: string): Promise<User> {
    const user = await this.users.findOne({
      where: { id },
      relations: { expertProfile: { services: true } },
    });
    if (!user) throw new NotFoundException('المستخدمة غير موجودة');
    return user;
  }

  /** Creates the user inside the caller's transaction when a manager is given. */
  create(input: CreateUserInput, manager?: EntityManager): Promise<User> {
    const repo = manager ? manager.getRepository(User) : this.users;
    return repo.save(
      repo.create({
        phone: input.phone,
        fullName: input.fullName,
        role: input.role,
        governorate: input.governorate ?? null,
        area: input.area ?? null,
        address: input.address ?? null,
        latitude: input.latitude ?? null,
        longitude: input.longitude ?? null,
        birthDate: input.birthDate ?? null,
      }),
    );
  }

  async markLoggedIn(user: User): Promise<void> {
    if (user.status === UserStatus.BLOCKED) {
      throw new ForbiddenException('تم إيقاف هذا الحساب، تواصلي مع الدعم');
    }
    await this.users.update(user.id, { lastLoginAt: new Date() });
  }

  async updateMe(id: string, dto: UpdateMeDto): Promise<User> {
    if (dto.governorate || dto.latitude !== undefined || dto.longitude !== undefined) {
      const current = await this.findById(id);
      const governorate = dto.governorate ?? current.governorate;
      const latitude = dto.latitude ?? current.latitude;
      const longitude = dto.longitude ?? current.longitude;
      if (governorate && latitude != null && longitude != null) {
        await this.geo.assertInside(governorate, latitude, longitude);
      }
    }
    await this.users.update(id, dto);
    return this.findById(id);
  }

  // ── Admin ──────────────────────────────────────────────

  async listCustomers(query: AdminUsersQueryDto): Promise<Paginated<AdminCustomerView>> {
    const qb = this.users
      .createQueryBuilder('u')
      .where('u.role = :role', { role: UserRole.CUSTOMER })
      .orderBy('u.createdAt', 'DESC')
      .skip(query.skip)
      .take(query.limit);

    if (query.status) qb.andWhere('u.status = :status', { status: query.status });
    if (query.q) {
      const q = query.q;
      qb.andWhere(
        new Brackets((w) =>
          w
            .where('u.fullName ILIKE :name', { name: `%${escapeLike(q)}%` })
            .orWhere('u.phone LIKE :phone', { phone: phonePattern(q) })
            .orWhere('u.area = :area', { area: q.trim() }),
        ),
      );
    }

    const [users, total] = await qb.getManyAndCount();
    const counts = await this.bookingCounts(users.map((u) => u.id));
    return paginate(
      users.map((u) => ({
        id: u.id,
        fullName: u.fullName,
        phone: u.phone,
        area: u.area,
        address: u.address,
        latitude: u.latitude,
        longitude: u.longitude,
        status: u.status,
        createdAt: u.createdAt,
        lastLoginAt: u.lastLoginAt,
        bookingsCount: counts.get(u.id) ?? 0,
      })),
      total,
      query,
    );
  }

  async customerTotals(): Promise<{
    total: number;
    newThisMonth: number;
    activeThisMonth: number;
  }> {
    const [total, newThisMonth, activeThisMonth] = await Promise.all([
      this.users.count({ where: { role: UserRole.CUSTOMER } }),
      this.users
        .createQueryBuilder('u')
        .where('u.role = :role', { role: UserRole.CUSTOMER })
        .andWhere(`u.created_at >= date_trunc('month', NOW())`)
        .getCount(),
      this.users
        .createQueryBuilder('u')
        .where('u.role = :role', { role: UserRole.CUSTOMER })
        .andWhere(`u.last_login_at >= NOW() - INTERVAL '30 days'`)
        .getCount(),
    ]);
    return { total, newThisMonth, activeThisMonth };
  }

  /** Blocking also kills every active session of the user immediately. */
  async setBlocked(id: string, blocked: boolean): Promise<User> {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('المستخدمة غير موجودة');
    if (user.role === UserRole.ADMIN) throw new BadRequestException('لا يمكن إيقاف حساب إداري');

    user.status = blocked ? UserStatus.BLOCKED : UserStatus.ACTIVE;
    await this.users.save(user);
    if (blocked) await this.sessions.revokeAll(id);
    else await this.sessions.forget(id);
    return user;
  }

  private async bookingCounts(userIds: string[]): Promise<Map<string, number>> {
    if (!userIds.length) return new Map();
    const rows = await this.users.manager
      .createQueryBuilder()
      .select('b.customer_id', 'id')
      .addSelect('COUNT(*)::int', 'count')
      .from('bookings', 'b')
      .where('b.customer_id IN (:...ids)', { ids: userIds })
      .groupBy('b.customer_id')
      .getRawMany<{ id: string; count: number }>();
    return new Map(rows.map((r) => [r.id, r.count]));
  }
}
