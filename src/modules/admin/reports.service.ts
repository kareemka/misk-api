import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import { Paginated, PaginationQueryDto, paginate } from '../../common/dto/pagination.dto';
import { BookingStatus } from '../../common/enums';
import { AppConfig } from '../../config/configuration';
import { RedisService } from '../../redis/redis.service';
import { WalletTransaction } from '../wallet/wallet-transaction.entity';
import { FinanceSummaryView, FinanceTransactionView, ReportView } from './dto/reports.dto';

const TZ = 'Asia/Baghdad';
const TTL_SECONDS = 60;
const DAY = `(b.scheduled_at AT TIME ZONE '${TZ}')::date`;
const COMPLETED = BookingStatus.COMPLETED;
/** One booking's commission, rounded up exactly like the wallet charge. `percent` is an integer from config. */
const share = (percent: number): string => `CEIL(b.price * ${Math.trunc(percent)} / 100.0)`;

/** Real aggregates behind the dashboard's Reports and Finance pages (cached for a minute). */
@Injectable()
export class ReportsService {
  private readonly commissionPercent: number;

  constructor(
    private readonly dataSource: DataSource,
    private readonly redis: RedisService,
    @InjectRepository(WalletTransaction)
    private readonly transactions: Repository<WalletTransaction>,
    config: ConfigService<AppConfig, true>,
  ) {
    this.commissionPercent = config.get('wallet', { infer: true }).commissionPercent;
  }

  report(days: number): Promise<ReportView> {
    return this.redis.remember(`stats:report:${days}`, TTL_SECONDS, () => this.buildReport(days));
  }

  finance(): Promise<FinanceSummaryView> {
    return this.redis.remember('stats:finance', TTL_SECONDS, () => this.buildFinance());
  }

  async transactionsPage(query: PaginationQueryDto): Promise<Paginated<FinanceTransactionView>> {
    const [rows, total] = await this.transactions.findAndCount({
      order: { createdAt: 'DESC' },
      skip: query.skip,
      take: query.limit,
    });
    const ids = [...new Set(rows.map((r) => r.expertUserId))];
    const names = ids.length
      ? await this.dataSource.query<{ id: string; full_name: string }[]>(
          'SELECT id, full_name FROM users WHERE id = ANY($1::uuid[])',
          [ids],
        )
      : [];
    const nameOf = new Map(names.map((n) => [n.id, n.full_name]));
    return paginate(
      rows.map((r) => ({
        id: r.id,
        expertName: nameOf.get(r.expertUserId) ?? '—',
        type: r.type,
        amount: r.amount,
        balanceAfter: r.balanceAfter,
        note: r.note,
        createdAt: r.createdAt,
      })),
      total,
      query,
    );
  }

  private async buildReport(days: number): Promise<ReportView> {
    const since = `(NOW() AT TIME ZONE '${TZ}')::date - ${days - 1}`;
    const inRange = `${DAY} >= ${since}`;
    const q = <T>(sql: string, params: unknown[] = []): Promise<T[]> =>
      this.dataSource.query(sql, params) as Promise<T[]>;

    const [totalsRow, daily, services, areas, experts, people] = await Promise.all([
      q<{ bookings: number; completed: number; cancelled: number; revenue: string; profit: string; rating: number }>(
        `SELECT COUNT(*)::int AS bookings,
                COUNT(*) FILTER (WHERE b.status = $1)::int AS completed,
                COUNT(*) FILTER (WHERE b.status IN ('cancelled','rejected'))::int AS cancelled,
                COALESCE(SUM(b.price) FILTER (WHERE b.status = $1), 0)::bigint AS revenue,
                COALESCE(SUM(${share(this.commissionPercent)}) FILTER (WHERE b.status = $1), 0)::bigint AS profit,
                COALESCE(AVG(b.rating), 0)::float AS rating
         FROM bookings b WHERE ${inRange}`,
        [COMPLETED],
      ),
      q<{ date: string; bookings: number; revenue: string }>(
        `SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
                COUNT(b.id)::int AS bookings,
                COALESCE(SUM(b.price) FILTER (WHERE b.status = $1), 0)::bigint AS revenue
         FROM generate_series(${since}, (NOW() AT TIME ZONE '${TZ}')::date, INTERVAL '1 day') AS d(day)
         LEFT JOIN bookings b ON ${DAY} = d.day::date
         GROUP BY d.day ORDER BY d.day ASC`,
        [COMPLETED],
      ),
      q<{ name: string; count: number; revenue: string }>(
        `SELECT s.name, COUNT(*)::int AS count,
                COALESCE(SUM(b.price) FILTER (WHERE b.status = $1), 0)::bigint AS revenue
         FROM bookings b JOIN services s ON s.id = b.service_id
         WHERE ${inRange} GROUP BY s.name ORDER BY count DESC, s.name LIMIT 6`,
        [COMPLETED],
      ),
      q<{ name: string; count: number }>(
        `SELECT b.area AS name, COUNT(*)::int AS count FROM bookings b
         WHERE ${inRange} GROUP BY b.area ORDER BY count DESC, b.area LIMIT 6`,
      ),
      q<{ name: string; completed: number; revenue: string; rating: number }>(
        `SELECT u.full_name AS name, COUNT(*)::int AS completed,
                COALESCE(SUM(b.price), 0)::bigint AS revenue,
                COALESCE(AVG(b.rating), 0)::float AS rating
         FROM bookings b JOIN users u ON u.id = b.expert_id
         WHERE ${inRange} AND b.status = $1
         GROUP BY u.id, u.full_name ORDER BY completed DESC, revenue DESC LIMIT 5`,
        [COMPLETED],
      ),
      q<{ customers: number; experts: number }>(
        `SELECT COUNT(*) FILTER (WHERE role = 'customer')::int AS customers,
                COUNT(*) FILTER (WHERE role = 'expert')::int AS experts
         FROM users WHERE (created_at AT TIME ZONE '${TZ}')::date >= ${since.replace(/b\./g, '')}`,
      ),
    ]);

    const t = totalsRow[0];
    const finished = t.completed + t.cancelled;
    const revenue = Number(t.revenue);
    return {
      days,
      totals: {
        bookings: t.bookings,
        completed: t.completed,
        cancelled: t.cancelled,
        revenue,
        profit: Number(t.profit),
        averageTicket: t.completed ? Math.round(revenue / t.completed) : 0,
        completionRate: finished ? Math.round((t.completed / finished) * 100) : 0,
        newCustomers: people[0].customers,
        newExperts: people[0].experts,
        ratingAverage: Number(t.rating.toFixed(2)),
      },
      daily: daily.map((d) => ({ date: d.date, bookings: d.bookings, revenue: Number(d.revenue) })),
      topServices: services.map((s) => ({ name: s.name, count: s.count, revenue: Number(s.revenue) })),
      topAreas: areas,
      topExperts: experts.map((e) => ({
        name: e.name,
        completed: e.completed,
        revenue: Number(e.revenue),
        rating: Number(e.rating.toFixed(1)),
      })),
    };
  }

  private async buildFinance(): Promise<FinanceSummaryView> {
    const [rev] = await this.dataSource.query<
      {
        today: string;
        month: string;
        total: string;
        count: number;
        profit_today: string;
        profit_month: string;
        profit_total: string;
      }[]
    >(
      `SELECT COALESCE(SUM(b.price) FILTER (WHERE ${DAY} = (NOW() AT TIME ZONE '${TZ}')::date), 0)::bigint AS today,
              COALESCE(SUM(b.price) FILTER (WHERE date_trunc('month', b.scheduled_at AT TIME ZONE '${TZ}') = date_trunc('month', NOW() AT TIME ZONE '${TZ}')), 0)::bigint AS month,
              COALESCE(SUM(b.price), 0)::bigint AS total,
              COUNT(*)::int AS count,
              COALESCE(SUM(${share(this.commissionPercent)}) FILTER (WHERE ${DAY} = (NOW() AT TIME ZONE '${TZ}')::date), 0)::bigint AS profit_today,
              COALESCE(SUM(${share(this.commissionPercent)}) FILTER (WHERE date_trunc('month', b.scheduled_at AT TIME ZONE '${TZ}') = date_trunc('month', NOW() AT TIME ZONE '${TZ}')), 0)::bigint AS profit_month,
              COALESCE(SUM(${share(this.commissionPercent)}), 0)::bigint AS profit_total
       FROM bookings b WHERE b.status = $1`,
      [COMPLETED],
    );
    const [wallets] = await this.dataSource.query<
      { total: string; holders: number; topped: string; deducted: string }[]
    >(
      `SELECT (SELECT COALESCE(SUM(wallet_balance), 0) FROM expert_profiles)::bigint AS total,
              (SELECT COUNT(*) FROM expert_profiles WHERE wallet_balance > 0)::int AS holders,
              (SELECT COALESCE(SUM(amount), 0) FROM wallet_transactions WHERE amount > 0)::bigint AS topped,
              (SELECT COALESCE(-SUM(amount), 0) FROM wallet_transactions WHERE amount < 0)::bigint AS deducted`,
    );
    const total = Number(rev.total);
    return {
      revenue: { today: Number(rev.today), month: Number(rev.month), allTime: total },
      profit: {
        today: Number(rev.profit_today),
        month: Number(rev.profit_month),
        allTime: Number(rev.profit_total),
        percent: this.commissionPercent,
      },
      averageTicket: rev.count ? Math.round(total / rev.count) : 0,
      completedBookings: rev.count,
      wallets: {
        total: Number(wallets.total),
        expertsWithBalance: wallets.holders,
        toppedUp: Number(wallets.topped),
        deducted: Number(wallets.deducted),
      },
    };
  }
}
