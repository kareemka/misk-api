import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Booking } from '../bookings/booking.entity';
import { ExpertProfile } from '../experts/expert-profile.entity';
import { WalletTransaction } from './wallet-transaction.entity';
import { WalletController } from './wallet.controller';
import { WalletService } from './wallet.service';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([ExpertProfile, WalletTransaction, Booking])],
  controllers: [WalletController],
  providers: [WalletService],
  exports: [WalletService],
})
export class WalletModule {}
