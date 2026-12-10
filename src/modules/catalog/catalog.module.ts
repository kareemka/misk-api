import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Booking } from '../bookings/booking.entity';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { ServiceCategory } from './service-category.entity';
import { Service } from './service.entity';

@Module({
  imports: [TypeOrmModule.forFeature([ServiceCategory, Service, Booking])],
  controllers: [CatalogController],
  providers: [CatalogService],
  exports: [CatalogService],
})
export class CatalogModule {}
