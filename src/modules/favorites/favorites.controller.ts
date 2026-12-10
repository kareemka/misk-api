import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { CurrentUser, Roles } from '../../common/decorators/auth.decorators';
import { Paginated, PaginationQueryDto } from '../../common/dto/pagination.dto';
import { UserRole } from '../../common/enums';
import { FavoriteServiceView, FavoritesService } from './favorites.service';

/** The signed-in customer's favourite services. */
@ApiTags('Favorites')
@ApiBearerAuth()
@Roles(UserRole.CUSTOMER)
@Controller('users/me/favorites')
export class FavoritesController {
  constructor(private readonly favorites: FavoritesService) {}

  @Get()
  list(
    @CurrentUser('sub') userId: string,
    @Query() query: PaginationQueryDto,
  ): Promise<Paginated<FavoriteServiceView>> {
    return this.favorites.list(userId, query);
  }

  @Get('ids')
  ids(@CurrentUser('sub') userId: string): Promise<string[]> {
    return this.favorites.ids(userId);
  }

  @Put(':serviceId')
  @HttpCode(204)
  add(
    @CurrentUser('sub') userId: string,
    @Param('serviceId', ParseUUIDPipe) serviceId: string,
  ): Promise<void> {
    return this.favorites.add(userId, serviceId);
  }

  @Delete(':serviceId')
  @HttpCode(204)
  remove(
    @CurrentUser('sub') userId: string,
    @Param('serviceId', ParseUUIDPipe) serviceId: string,
  ): Promise<void> {
    return this.favorites.remove(userId, serviceId);
  }
}
