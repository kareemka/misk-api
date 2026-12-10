import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, EntityManager, In, Repository } from 'typeorm';

import { paginate, Paginated } from '../../common/dto/pagination.dto';
import { ExpertStatus } from '../../common/enums';
import { escapeLike, phonePattern } from '../../common/utils/sql.util';
import { RedisService } from '../../redis/redis.service';
import { RegisterExpertDto } from '../auth/dto/auth.dto';
import { Service } from '../catalog/service.entity';
import {
  AdminExpertsQueryDto,
  ListExpertsQueryDto,
  PublicExpertView,
  UpdateExpertProfileDto,
} from './dto/expert.dto';
import { ExpertProfile } from './expert-profile.entity';

type ExpertProfileInput = Omit<
  RegisterExpertDto,
  'registrationToken' | 'fullName' | 'governorate' | 'area' | 'latitude' | 'longitude' | 'birthDate'
>;

@Injectable()
export class ExpertsService {
  constructor(
    @InjectRepository(ExpertProfile) private readonly profiles: Repository<ExpertProfile>,
    @InjectRepository(Service) private readonly services: Repository<Service>,
    private readonly redis: RedisService,
  ) {}

  /** Called during registration, inside the same transaction as the user row. */
  async createForUser(
    manager: EntityManager,
    userId: string,
    input: ExpertProfileInput,
  ): Promise<ExpertProfile> {
    const services = await this.loadServices(input.serviceIds, manager);
    const repo = manager.getRepository(ExpertProfile);
    return repo.save(
      repo.create({
        userId,
        bio: input.bio,
        yearsOfExperience: input.yearsOfExperience,
        serviceAreas: input.serviceAreas,
        hasOwnTools: input.hasOwnTools,
        instagramHandle: input.instagramHandle ?? null,
        nationalIdNumber: input.nationalIdNumber ?? null,
        portfolioUrls: input.portfolioUrls ?? [],
        status: ExpertStatus.PENDING,
        services,
      }),
    );
  }

  async listApproved(query: ListExpertsQueryDto): Promise<Paginated<PublicExpertView>> {
    const qb = this.profiles
      .createQueryBuilder('p')
      .innerJoinAndSelect('p.user', 'u')
      .leftJoinAndSelect('p.services', 's')
      .where('p.status = :status', { status: ExpertStatus.APPROVED })
      .orderBy('p.isAvailable', 'DESC')
      .addOrderBy('p.ratingAverage', 'DESC')
      .addOrderBy('p.completedBookings', 'DESC')
      .skip(query.skip)
      .take(query.limit);

    if (query.area) qb.andWhere(':area = ANY(p.serviceAreas)', { area: query.area });
    if (query.serviceId) {
      qb.andWhere(
        'EXISTS (SELECT 1 FROM expert_services es WHERE es.expert_profile_id = p.id AND es.service_id = :serviceId)',
        { serviceId: query.serviceId },
      );
    }

    const [items, total] = await qb.getManyAndCount();
    return paginate(
      items.map((p) => this.toPublic(p)),
      total,
      query,
    );
  }

  async findPublic(id: string): Promise<PublicExpertView> {
    const profile = await this.profiles.findOne({
      where: { id, status: ExpertStatus.APPROVED },
      relations: { user: true, services: true },
    });
    if (!profile) throw new NotFoundException('الخبيرة غير موجودة');
    return this.toPublic(profile);
  }

  async findByUserId(userId: string): Promise<ExpertProfile> {
    const profile = await this.profiles.findOne({
      where: { userId },
      relations: { services: true },
    });
    if (!profile) throw new NotFoundException('لم يتم العثور على ملف الخبيرة');
    return profile;
  }

  async updateMine(userId: string, dto: UpdateExpertProfileDto): Promise<ExpertProfile> {
    const profile = await this.findByUserId(userId);
    const { serviceIds, ...fields } = dto;
    Object.assign(profile, fields);
    if (serviceIds) profile.services = await this.loadServices(serviceIds);
    await this.profiles.save(profile);
    return this.findByUserId(userId);
  }

  async setAvailability(userId: string, isAvailable: boolean): Promise<ExpertProfile> {
    const profile = await this.findByUserId(userId);
    if (profile.status !== ExpertStatus.APPROVED) {
      throw new ConflictException('حسابج قيد المراجعة، تقدرين تستلمين حجوزات بعد الموافقة');
    }
    profile.isAvailable = isAvailable;
    return this.profiles.save(profile);
  }

  // ── Admin ──────────────────────────────────────────────

  async listForAdmin(query: AdminExpertsQueryDto): Promise<Paginated<ExpertProfile>> {
    const qb = this.profiles
      .createQueryBuilder('p')
      .innerJoinAndSelect('p.user', 'u')
      .leftJoinAndSelect('p.services', 's')
      .orderBy('p.createdAt', 'DESC')
      .skip(query.skip)
      .take(query.limit);

    if (query.status) qb.andWhere('p.status = :status', { status: query.status });
    if (query.q) {
      const q = query.q;
      qb.andWhere(
        new Brackets((w) =>
          w
            .where('u.fullName ILIKE :name', { name: `%${escapeLike(q)}%` })
            .orWhere('u.phone LIKE :phone', { phone: phonePattern(q) })
            .orWhere(':area = ANY(p.serviceAreas)', { area: q.trim() }),
        ),
      );
    }

    const [items, total] = await qb.getManyAndCount();
    return paginate(items, total, query);
  }

  /** Counts per status, for the dashboard filters. */
  async countByStatus(): Promise<Record<ExpertStatus, number> & { available: number }> {
    const rows = await this.profiles
      .createQueryBuilder('p')
      .select('p.status', 'status')
      .addSelect('COUNT(*)::int', 'count')
      .groupBy('p.status')
      .getRawMany<{ status: ExpertStatus; count: number }>();
    const result = Object.fromEntries(Object.values(ExpertStatus).map((s) => [s, 0])) as Record<
      ExpertStatus,
      number
    >;
    for (const row of rows) result[row.status] = row.count;
    const available = await this.profiles.count({
      where: { status: ExpertStatus.APPROVED, isAvailable: true },
    });
    return { ...result, available };
  }

  async review(profileId: string, approve: boolean, reason?: string): Promise<ExpertProfile> {
    const profile = await this.profiles.findOne({
      where: { id: profileId },
      relations: { user: true },
    });
    if (!profile) throw new NotFoundException('ملف الخبيرة غير موجود');

    profile.status = approve ? ExpertStatus.APPROVED : ExpertStatus.REJECTED;
    profile.rejectionReason = approve ? null : (reason ?? null);
    profile.approvedAt = approve ? new Date() : null;
    if (!approve) profile.isAvailable = false;
    await this.profiles.save(profile);
    await this.redis.delByPrefix('stats:');
    return this.findForAdmin(profileId);
  }

  async userIdOfProfile(profileId: string): Promise<string | null> {
    const profile = await this.profiles.findOne({
      where: { id: profileId },
      select: { id: true, userId: true },
    });
    return profile?.userId ?? null;
  }

  async suspend(profileId: string): Promise<ExpertProfile> {
    const profile = await this.profiles.findOne({ where: { id: profileId } });
    if (!profile) throw new NotFoundException('ملف الخبيرة غير موجود');
    profile.status = ExpertStatus.SUSPENDED;
    profile.isAvailable = false;
    await this.profiles.save(profile);
    await this.redis.delByPrefix('stats:');
    return this.findForAdmin(profileId);
  }

  private async findForAdmin(profileId: string): Promise<ExpertProfile> {
    const profile = await this.profiles.findOne({
      where: { id: profileId },
      relations: { user: true, services: true },
    });
    if (!profile) throw new NotFoundException('ملف الخبيرة غير موجود');
    return profile;
  }

  // ── Helpers ────────────────────────────────────────────

  private async loadServices(ids: string[], manager?: EntityManager): Promise<Service[]> {
    const repo = manager ? manager.getRepository(Service) : this.services;
    const unique = [...new Set(ids)];
    const found = await repo.find({ where: { id: In(unique), isActive: true } });
    if (found.length !== unique.length) {
      throw new BadRequestException('بعض الخدمات المختارة غير متوفرة');
    }
    return found;
  }

  toPublic(p: ExpertProfile): PublicExpertView {
    return {
      id: p.id,
      fullName: p.user.fullName,
      avatarUrl: p.user.avatarUrl,
      bio: p.bio,
      yearsOfExperience: p.yearsOfExperience,
      serviceAreas: p.serviceAreas,
      hasOwnTools: p.hasOwnTools,
      instagramHandle: p.instagramHandle,
      portfolioUrls: p.portfolioUrls,
      isAvailable: p.isAvailable,
      ratingAverage: p.ratingAverage,
      ratingCount: p.ratingCount,
      completedBookings: p.completedBookings,
      services: (p.services ?? []).map((s) => ({
        id: s.id,
        name: s.name,
        price: s.price,
        durationMinutes: s.durationMinutes,
      })),
    };
  }
}
