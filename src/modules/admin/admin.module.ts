import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Booking } from '../bookings/booking.entity';
import { BookingsModule } from '../bookings/bookings.module';
import { CatalogModule } from '../catalog/catalog.module';
import { ExpertsModule } from '../experts/experts.module';
import { UsersModule } from '../users/users.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { ReportsService } from './reports.service';
import { WalletTransaction } from '../wallet/wallet-transaction.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([Booking, WalletTransaction]),
    ExpertsModule,
    BookingsModule,
    UsersModule,
    CatalogModule,
  ],
  controllers: [AdminController],
  providers: [AdminService, ReportsService],
})
export class AdminModule {}
