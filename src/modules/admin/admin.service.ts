import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { BookingStatus, ExpertStatus } from '../../common/enums';
import { RedisService } from '../../redis/redis.service';
import { Booking } from '../bookings/booking.entity';
import { BookingsService } from '../bookings/bookings.service';
import { ExpertsService } from '../experts/experts.service';
import { UsersService } from '../users/users.service';

export interface DashboardStats {
  today: {
    bookings: number;
    revenue: number;
    averageTicket: number;
    byStatus: Record<BookingStatus, number>;
  };
  /** Completed revenue for each of the last 7 days (oldest first, today last). */
  week: { date: string; total: number; bookings: number }[];
  bookings: { total: number; byStatus: Record<BookingStatus, number>; completionRate: number };
  experts: Record<ExpertStatus, number> & { available: number; ratingAverage: number };
  customers: { total: number; newThisMonth: number; activeThisMonth: number };
  generatedAt: string;
}

const STATS_TTL_SECONDS = 60;
const TZ = 'Asia/Baghdad';

/** Aggregates for the admin dashboard, cached in Redis for a minute. */
@Injectable()
export class AdminService {
  constructor(
    @InjectRepository(Booking) private readonly bookingsRepo: Repository<Booking>,
    private readonly bookings: BookingsService,
    private readonly experts: ExpertsService,
    private readonly users: UsersService,
    private readonly redis: RedisService,
  ) {}

  stats(): Promise<DashboardStats> {
    return this.redis.remember('stats:dashboard', STATS_TTL_SECONDS, () => this.compute());
  }

  private async compute(): Promise<DashboardStats> {
    const [today, week, allByStatus, experts, rating, customers] = await Promise.all([
      this.todayStats(),
      this.weekRevenue(),
      this.bookings.countByStatus(),
      this.experts.countByStatus(),
      this.bookingsRepo
        .createQueryBuilder('b')
        .select('COALESCE(AVG(b.rating), 0)::float', 'avg')
        .where('b.rating IS NOT NULL')
        .getRawOne<{ avg: number }>(),
      this.users.customerTotals(),
    ]);

    const total = Object.values(allByStatus).reduce((a, b) => a + b, 0);
    const finished = allByStatus.completed + allByStatus.cancelled + allByStatus.rejected;

    return {
      today,
      week,
      bookings: {
        total,
        byStatus: allByStatus,
        completionRate: finished ? Math.round((allByStatus.completed / finished) * 100) : 0,
      },
      experts: { ...experts, ratingAverage: Number((rating?.avg ?? 0).toFixed(2)) },
      customers,
      generatedAt: new Date().toISOString(),
    };
  }

  private async todayStats(): Promise<DashboardStats['today']> {
    const rows = await this.bookingsRepo
      .createQueryBuilder('b')
      .select('b.status', 'status')
      .addSelect('COUNT(*)::int', 'count')
      .addSelect('COALESCE(SUM(b.price), 0)::bigint', 'revenue')
      .where(`(b.scheduled_at AT TIME ZONE '${TZ}')::date = (NOW() AT TIME ZONE '${TZ}')::date`)
      .groupBy('b.status')
      .getRawMany<{ status: BookingStatus; count: number; revenue: string }>();

    const byStatus = Object.fromEntries(Object.values(BookingStatus).map((s) => [s, 0])) as Record<
      BookingStatus,
      number
    >;
    let revenue = 0;
    let paidBookings = 0;
    for (const row of rows) {
      byStatus[row.status] = row.count;
      if (row.status === BookingStatus.COMPLETED) {
        revenue = Number(row.revenue);
        paidBookings = row.count;
      }
    }
    return {
      bookings: Object.values(byStatus).reduce((a, b) => a + b, 0),
      revenue,
      averageTicket: paidBookings ? Math.round(revenue / paidBookings) : 0,
      byStatus,
    };
  }

  private async weekRevenue(): Promise<DashboardStats['week']> {
    // generate_series guarantees 7 rows even for days without bookings.
    const rows = await this.bookingsRepo.query(
      `
      SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
             COALESCE(SUM(b.price) FILTER (WHERE b.status = $1), 0)::bigint AS total,
             COUNT(b.id)::int AS bookings
      FROM generate_series(
             (NOW() AT TIME ZONE '${TZ}')::date - 6,
             (NOW() AT TIME ZONE '${TZ}')::date,
             INTERVAL '1 day'
           ) AS d(day)
      LEFT JOIN bookings b
        ON (b.scheduled_at AT TIME ZONE '${TZ}')::date = d.day::date
      GROUP BY d.day
      ORDER BY d.day ASC
      `,
      [BookingStatus.COMPLETED],
    );
    return (rows as { date: string; total: string; bookings: number }[]).map((r) => ({
      date: r.date,
      total: Number(r.total),
      bookings: r.bookings,
    }));
  }
}
