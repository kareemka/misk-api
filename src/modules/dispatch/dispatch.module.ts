import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Booking } from '../bookings/booking.entity';
import { ExpertProfile } from '../experts/expert-profile.entity';
import { BookingOffer } from './booking-offer.entity';
import { DispatchService } from './dispatch.service';

@Module({
  imports: [TypeOrmModule.forFeature([Booking, BookingOffer, ExpertProfile])],
  providers: [DispatchService],
  exports: [DispatchService],
})
export class DispatchModule {}
