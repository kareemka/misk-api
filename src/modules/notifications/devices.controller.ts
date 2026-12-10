import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '../../common/decorators/auth.decorators';
import { RegisterDeviceDto, UnregisterDeviceDto } from './dto/device.dto';
import { PushService } from './push.service';

@ApiTags('Devices')
@ApiBearerAuth()
@Controller('devices')
export class DevicesController {
  constructor(private readonly push: PushService) {}

  /** Called by the apps after sign-in and whenever Firebase rotates the token. */
  @Post()
  @HttpCode(204)
  async register(
    @CurrentUser('sub') userId: string,
    @Body() dto: RegisterDeviceDto,
  ): Promise<void> {
    await this.push.register(userId, dto.token, dto.platform);
  }

  /** Called on sign-out so a shared phone stops receiving the previous user's notifications. */
  @Post('unregister')
  @HttpCode(204)
  async unregister(
    @CurrentUser('sub') userId: string,
    @Body() dto: UnregisterDeviceDto,
  ): Promise<void> {
    await this.push.unregister(userId, dto.token);
  }
}
