import {
  Body,
  Controller,
  Get,
  Ip,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { CurrentUser, Roles } from '../../common/decorators/auth.decorators';
import { Paginated, PaginationQueryDto } from '../../common/dto/pagination.dto';
import { UserRole } from '../../common/enums';
import { AuditService } from '../../security/audit.service';
import { BookingsService } from '../bookings/bookings.service';
import {
  AdminBookingsQueryDto,
  AssignExpertDto,
  BookingView,
  CancelBookingDto,
} from '../bookings/dto/booking.dto';
import { CatalogService } from '../catalog/catalog.service';
import {
  CreateCategoryDto,
  CreateServiceDto,
  UpdateCategoryDto,
  UpdateServiceDto,
} from '../catalog/dto/catalog-admin.dto';
import { ServiceCategory } from '../catalog/service-category.entity';
import { Service } from '../catalog/service.entity';
import { AdminExpertsQueryDto, RejectExpertDto } from '../experts/dto/expert.dto';
import { ExpertProfile } from '../experts/expert-profile.entity';
import { ExpertsService } from '../experts/experts.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AdjustWalletDto } from '../wallet/dto/wallet.dto';
import { WalletService } from '../wallet/wallet.service';
import { AdminCustomerView, AdminUsersQueryDto } from '../users/dto/admin-users.dto';
import { User } from '../users/user.entity';
import { UsersService } from '../users/users.service';
import { AdminService, DashboardStats } from './admin.service';
import { FinanceSummaryView, FinanceTransactionView, ReportQueryDto, ReportView } from './dto/reports.dto';
import { ReportsService } from './reports.service';

/** Admin-only API used by the dashboard. Every state change is audited. */
@ApiTags('Admin')
@ApiBearerAuth()
@Roles(UserRole.ADMIN)
@Throttle({ default: { limit: 300, ttl: 60_000 } })
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly experts: ExpertsService,
    private readonly bookings: BookingsService,
    private readonly users: UsersService,
    private readonly catalog: CatalogService,
    private readonly audit: AuditService,
    private readonly wallet: WalletService,
    private readonly notifications: NotificationsService,
    private readonly reports: ReportsService,
  ) {}

  @Get('stats')
  stats(): Promise<DashboardStats> {
    return this.admin.stats();
  }

  @Get('reports')
  report(@Query() query: ReportQueryDto): Promise<ReportView> {
    return this.reports.report(query.days);
  }

  @Get('finance/summary')
  financeSummary(): Promise<FinanceSummaryView> {
    return this.reports.finance();
  }

  @Get('finance/transactions')
  financeTransactions(
    @Query() query: PaginationQueryDto,
  ): Promise<Paginated<FinanceTransactionView>> {
    return this.reports.transactionsPage(query);
  }

  // ── Experts ────────────────────────────────────────────

  @Get('experts')
  listExperts(@Query() query: AdminExpertsQueryDto): Promise<Paginated<ExpertProfile>> {
    return this.experts.listForAdmin(query);
  }

  @Patch('experts/:id/approve')
  async approve(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('sub') actorId: string,
    @Ip() ip: string,
  ): Promise<ExpertProfile> {
    const profile = await this.experts.review(id, true);
    await this.audit.record({ actorId, action: 'expert.approve', targetId: id, ip });
    this.notifications.toUser(
      profile.userId,
      'system',
      'تمت الموافقة على طلبج 🎉',
      'صار حسابج فعّال، تگدرين تستقبلين الطلبات.',
    );
    return profile;
  }

  @Patch('experts/:id/reject')
  async reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectExpertDto,
    @CurrentUser('sub') actorId: string,
    @Ip() ip: string,
  ): Promise<ExpertProfile> {
    const profile = await this.experts.review(id, false, dto.reason);
    await this.audit.record({
      actorId,
      action: 'expert.reject',
      targetId: id,
      meta: { reason: dto.reason },
      ip,
    });
    this.notifications.toUser(
      profile.userId,
      'system',
      'طلب الانضمام لم يُقبل',
      dto.reason ? `السبب: ${dto.reason}` : 'تواصلي مع الدعم لمعرفة التفاصيل.',
    );
    return profile;
  }

  @Patch('experts/:id/suspend')
  async suspend(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('sub') actorId: string,
    @Ip() ip: string,
  ): Promise<ExpertProfile> {
    const profile = await this.experts.suspend(id);
    await this.audit.record({ actorId, action: 'expert.suspend', targetId: id, ip });
    return profile;
  }

  /** Wallet operation by an admin: top-up or deduction. Audited, and applied once per requestId. */
  @Post('experts/:id/wallet')
  async adjustWallet(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdjustWalletDto,
    @CurrentUser('sub') actorId: string,
    @Ip() ip: string,
  ): Promise<{ balance: number }> {
    const balance = await this.wallet.adjust(
      id,
      dto.type,
      dto.amount,
      actorId,
      dto.note,
      dto.requestId,
    );
    await this.audit.record({
      actorId,
      action: dto.type === 'topup' ? 'wallet.topup' : 'wallet.deduction',
      targetId: id,
      meta: { amount: dto.amount, note: dto.note, requestId: dto.requestId, balance },
      ip,
    });
    const walletUser = await this.experts.userIdOfProfile(id);
    if (walletUser) {
      this.notifications.toUser(
        walletUser,
        'wallet',
        dto.type === 'topup' ? 'تم شحن محفظتج' : 'تم خصم من محفظتج',
        `${dto.amount.toLocaleString('en-US')} د.ع · الرصيد الحالي ${balance.toLocaleString('en-US')} د.ع`,
      );
    }
    return { balance };
  }

  /** The wallet ledger of an expert (top-ups, deductions) with her balance. */
  @Get('experts/:id/wallet')
  walletHistory(@Param('id', ParseUUIDPipe) id: string, @Query() query: PaginationQueryDto) {
    return this.wallet.historyByProfile(id, query);
  }

  // ── Customers ──────────────────────────────────────────

  @Get('customers')
  listCustomers(@Query() query: AdminUsersQueryDto): Promise<Paginated<AdminCustomerView>> {
    return this.users.listCustomers(query);
  }

  @Patch('users/:id/block')
  async block(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('sub') actorId: string,
    @Ip() ip: string,
  ): Promise<User> {
    const user = await this.users.setBlocked(id, true);
    await this.audit.record({ actorId, action: 'user.block', targetId: id, ip });
    return user;
  }

  @Patch('users/:id/unblock')
  async unblock(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('sub') actorId: string,
    @Ip() ip: string,
  ): Promise<User> {
    const user = await this.users.setBlocked(id, false);
    await this.audit.record({ actorId, action: 'user.unblock', targetId: id, ip });
    return user;
  }

  // ── Bookings ───────────────────────────────────────────

  @Get('bookings')
  listBookings(@Query() query: AdminBookingsQueryDto): Promise<Paginated<BookingView>> {
    return this.bookings.listAll(query);
  }

  @Patch('bookings/:id/assign')
  async assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignExpertDto,
    @CurrentUser('sub') actorId: string,
    @Ip() ip: string,
  ): Promise<BookingView> {
    const booking = await this.bookings.assignExpert(id, dto.expertId);
    await this.audit.record({
      actorId,
      action: 'booking.assign',
      targetId: id,
      meta: { expertId: dto.expertId },
      ip,
    });
    return booking;
  }

  @Patch('bookings/:id/cancel')
  async cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelBookingDto,
    @CurrentUser('sub') actorId: string,
    @Ip() ip: string,
  ): Promise<BookingView> {
    const booking = await this.bookings.adminCancel(id, dto.reason);
    await this.audit.record({
      actorId,
      action: 'booking.cancel',
      targetId: id,
      meta: { reason: dto.reason },
      ip,
    });
    return booking;
  }

  // ── Catalog (specialties & services) ───────────────────

  @Get('catalog')
  listCatalog(): Promise<ServiceCategory[]> {
    return this.catalog.listAllForAdmin();
  }

  @Post('categories')
  async createCategory(
    @Body() dto: CreateCategoryDto,
    @CurrentUser('sub') actorId: string,
    @Ip() ip: string,
  ): Promise<ServiceCategory> {
    const category = await this.catalog.createCategory(dto);
    await this.audit.record({
      actorId,
      action: 'category.create',
      targetId: category.id,
      meta: { name: dto.name },
      ip,
    });
    return category;
  }

  @Patch('categories/:id')
  async updateCategory(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
    @CurrentUser('sub') actorId: string,
    @Ip() ip: string,
  ): Promise<ServiceCategory> {
    const category = await this.catalog.updateCategory(id, dto);
    await this.audit.record({
      actorId,
      action: 'category.update',
      targetId: id,
      meta: { ...dto },
      ip,
    });
    return category;
  }

  @Post('services')
  async createService(
    @Body() dto: CreateServiceDto,
    @CurrentUser('sub') actorId: string,
    @Ip() ip: string,
  ): Promise<Service> {
    const service = await this.catalog.createService(dto);
    await this.audit.record({
      actorId,
      action: 'service.create',
      targetId: service.id,
      meta: { name: dto.name, price: dto.price },
      ip,
    });
    return service;
  }

  @Patch('services/:id')
  async updateService(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateServiceDto,
    @CurrentUser('sub') actorId: string,
    @Ip() ip: string,
  ): Promise<Service> {
    const service = await this.catalog.updateService(id, dto);
    await this.audit.record({
      actorId,
      action: 'service.update',
      targetId: id,
      meta: { ...dto },
      ip,
    });
    return service;
  }
}
