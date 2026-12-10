import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional } from 'class-validator';

export const REPORT_PERIODS = [7, 30, 90] as const;

export class ReportQueryDto {
  @ApiPropertyOptional({ enum: REPORT_PERIODS, default: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsIn([...REPORT_PERIODS])
  days = 30;
}

export interface ReportView {
  days: number;
  totals: {
    bookings: number;
    completed: number;
    cancelled: number;
    revenue: number;
    /** Misk's share of the completed bookings. */
    profit: number;
    averageTicket: number;
    completionRate: number;
    newCustomers: number;
    newExperts: number;
    ratingAverage: number;
  };
  daily: { date: string; bookings: number; revenue: number }[];
  topServices: { name: string; count: number; revenue: number }[];
  topAreas: { name: string; count: number }[];
  topExperts: { name: string; completed: number; revenue: number; rating: number }[];
}

export interface FinanceSummaryView {
  revenue: { today: number; month: number; allTime: number };
  /** Misk's share (the wallet commission) of that revenue. */
  profit: { today: number; month: number; allTime: number; percent: number };
  averageTicket: number;
  completedBookings: number;
  wallets: { total: number; expertsWithBalance: number; toppedUp: number; deducted: number };
}

export interface FinanceTransactionView {
  id: string;
  expertName: string;
  type: string;
  amount: number;
  balanceAfter: number;
  note: string | null;
  createdAt: Date;
}
