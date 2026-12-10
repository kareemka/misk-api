import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';

import { paginate, PaginationQueryDto } from '../../common/dto/pagination.dto';
import { BookingStatus } from '../../common/enums';
import { AppConfig } from '../../config/configuration';
import { Booking } from '../bookings/booking.entity';
import { ExpertProfile } from '../experts/expert-profile.entity';
import { WalletTransaction } from './wallet-transaction.entity';
import { hasEnoughBalance, requiredBalance } from './wallet.util';

@Injectable()
export class WalletService {
  /** The share of a service's price an expert's wallet must cover (default 20%). */
  readonly minPercent: number;

  /** The share of a completed service's price taken from her wallet (default 20%). */
  readonly commissionPercent: number;

  constructor(
    @InjectRepository(ExpertProfile) private readonly profiles: Repository<ExpertProfile>,
    @InjectRepository(WalletTransaction)
    private readonly transactions: Repository<WalletTransaction>,
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    private readonly dataSource: DataSource,
    config: ConfigService<AppConfig, true>,
  ) {
    const wallet = config.get('wallet', { infer: true });
    this.minPercent = wallet.minPercent;
    this.commissionPercent = wallet.commissionPercent;
  }

  required(price: number): number {
    return requiredBalance(price, this.minPercent);
  }

  async balanceOf(expertUserId: string): Promise<number> {
    const profile = await this.profiles.findOne({
      where: { userId: expertUserId },
      select: { id: true, walletBalance: true },
    });
    return profile?.walletBalance ?? 0;
  }

  /** Throws when her wallet does not cover [price]'s share. Pass the transaction's [manager] to check inside it. */
  async assertCanTake(expertUserId: string, price: number, manager?: EntityManager): Promise<void> {
    const repo = manager ? manager.getRepository(ExpertProfile) : this.profiles;
    const profile = await repo.findOne({
      where: { userId: expertUserId },
      select: { id: true, walletBalance: true },
    });
    const balance = profile?.walletBalance ?? 0;
    if (!hasEnoughBalance(balance, price, this.minPercent)) {
      throw new ConflictException(
        `رصيد محفظتج لا يكفي لهذا الطلب، الحد الأدنى ${this.required(price).toLocaleString('en-US')} د.ع. اشحني محفظتج وحاولي مرة ثانية`,
      );
    }
  }

  /**
   * Takes Misk's share of a completed booking. Runs inside the transaction that completes it,
   * and the unique reference means one booking is charged once. The balance may go below zero
   * (she took several bookings on the same money): the debt is covered by her next top-up.
   */
  async chargeCommission(
    manager: EntityManager,
    booking: { id: string; code: string; price: number },
    expertUserId: string,
  ): Promise<{ amount: number; balance: number } | null> {
    const amount = requiredBalance(booking.price, this.commissionPercent);
    if (amount <= 0) return null;
    const profile = await manager
      .getRepository(ExpertProfile)
      .createQueryBuilder('p')
      .setLock('pessimistic_write')
      .where('p.userId = :expertUserId', { expertUserId })
      .getOne();
    if (!profile) throw new NotFoundException('الخبيرة غير موجودة');

    const balance = profile.walletBalance - amount;
    await manager.update(ExpertProfile, { id: profile.id }, { walletBalance: balance });
    await manager.save(
      manager.create(WalletTransaction, {
        expertUserId,
        amount: -amount,
        balanceAfter: balance,
        type: 'commission',
        note: `عمولة ${this.commissionPercent}% عن الحجز ${booking.code}`,
        createdBy: null,
        reference: `commission:${booking.id}`,
      }),
    );
    return { amount, balance };
  }

  /**
   * Admin: adds money ("topup") or takes it back ("deduction"). Every operation is an
   * immutable ledger row (amount, balance after, who, why); rows are never edited.
   * The expert row is locked while it runs, and a repeated [requestId] returns the first result.
   */
  async adjust(
    profileId: string,
    type: 'topup' | 'deduction',
    amount: number,
    actorId: string,
    note?: string,
    requestId?: string,
  ): Promise<number> {
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new BadRequestException('المبلغ لازم يكون رقماً صحيحاً أكبر من صفر');
    }
    return this.dataSource.transaction(async (manager) => {
      const profile = await manager
        .getRepository(ExpertProfile)
        .createQueryBuilder('p')
        .setLock('pessimistic_write')
        .where('p.id = :id', { id: profileId })
        .getOne();
      if (!profile) throw new NotFoundException('الخبيرة غير موجودة');

      if (requestId) {
        const done = await manager.findOne(WalletTransaction, { where: { reference: requestId } });
        if (done) return done.balanceAfter; // the same operation arrived twice
      }

      const signed = type === 'topup' ? amount : -amount;
      const balance = profile.walletBalance + signed;
      if (type === 'deduction' && balance < 0) {
        throw new BadRequestException(
          `الخصم أكبر من رصيد المحفظة (${profile.walletBalance.toLocaleString('en-US')} د.ع)`,
        );
      }

      profile.walletBalance = balance;
      await manager.save(profile);
      await manager.save(
        manager.create(WalletTransaction, {
          expertUserId: profile.userId,
          amount: signed,
          balanceAfter: balance,
          type,
          note: note ?? null,
          createdBy: actorId,
          reference: requestId ?? null,
        }),
      );
      return balance;
    });
  }

  /** Admin: the ledger of one expert (by profile id), newest first. */
  async historyByProfile(profileId: string, query: PaginationQueryDto) {
    const profile = await this.profiles.findOne({
      where: { id: profileId },
      select: { id: true, userId: true },
    });
    if (!profile) throw new NotFoundException('الخبيرة غير موجودة');
    return this.history(profile.userId, query);
  }

  /** Total price of the services she completed. */
  private async earningsOf(expertUserId: string): Promise<number> {
    const row = await this.bookings
      .createQueryBuilder('b')
      .select('COALESCE(SUM(b.price), 0)', 'sum')
      .where('b.expert_id = :expertUserId', { expertUserId })
      .andWhere('b.status = :status', { status: BookingStatus.COMPLETED })
      .getRawOne<{ sum: string }>();
    return Number(row?.sum ?? 0);
  }

  async history(expertUserId: string, query: PaginationQueryDto) {
    const [rows, total] = await this.transactions.findAndCount({
      where: { expertUserId },
      order: { createdAt: 'DESC' },
      skip: query.skip,
      take: query.limit,
    });
    return {
      ...paginate(
        rows.map((t) => ({
          id: t.id,
          amount: t.amount,
          balanceAfter: t.balanceAfter,
          type: t.type,
          note: t.note,
          at: t.createdAt,
        })),
        total,
        query,
      ),
      balance: await this.balanceOf(expertUserId),
      minPercent: this.minPercent,
      earnings: await this.earningsOf(expertUserId),
    };
  }
}
