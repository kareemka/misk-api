import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Service } from '../catalog/service.entity';
import { FavoriteService } from './favorite.entity';
import { FavoritesController } from './favorites.controller';
import { FavoritesService } from './favorites.service';

@Module({
  imports: [TypeOrmModule.forFeature([FavoriteService, Service])],
  controllers: [FavoritesController],
  providers: [FavoritesService],
})
export class FavoritesModule {}
