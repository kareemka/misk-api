import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { GeoModule } from '../geo/geo.module';
import { AddressesController } from './addresses.controller';
import { AddressesService } from './addresses.service';
import { UserAddress } from './user-address.entity';

@Module({
  imports: [TypeOrmModule.forFeature([UserAddress]), GeoModule],
  controllers: [AddressesController],
  providers: [AddressesService],
})
export class AddressesModule {}
