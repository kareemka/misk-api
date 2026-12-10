import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { CurrentUser, Roles } from '../../common/decorators/auth.decorators';
import { UserRole } from '../../common/enums';
import { AddressesService } from './addresses.service';
import { CreateAddressDto, UpdateAddressDto } from './dto/address.dto';
import { UserAddress } from './user-address.entity';

/** The signed-in customer's saved addresses. */
@ApiTags('Addresses')
@ApiBearerAuth()
@Roles(UserRole.CUSTOMER)
@Controller('users/me/addresses')
export class AddressesController {
  constructor(private readonly addresses: AddressesService) {}

  @Get()
  list(@CurrentUser('sub') userId: string): Promise<UserAddress[]> {
    return this.addresses.list(userId);
  }

  @Post()
  create(@CurrentUser('sub') userId: string, @Body() dto: CreateAddressDto): Promise<UserAddress> {
    return this.addresses.create(userId, dto);
  }

  @Patch(':id')
  update(
    @CurrentUser('sub') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAddressDto,
  ): Promise<UserAddress> {
    return this.addresses.update(userId, id, dto);
  }

  @Patch(':id/default')
  makeDefault(
    @CurrentUser('sub') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<UserAddress[]> {
    return this.addresses.makeDefault(userId, id);
  }

  /** Returns the remaining list so the app can replace it in one step. */
  @Delete(':id')
  remove(
    @CurrentUser('sub') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<UserAddress[]> {
    return this.addresses.remove(userId, id);
  }
}
