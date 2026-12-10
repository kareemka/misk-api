import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { AuthUser, CurrentUser, Roles } from '../../common/decorators/auth.decorators';
import { UserRole } from '../../common/enums';
import { LocationFixDto } from './location-fix.dto';
import { RealtimeService } from './realtime.service';

/** Live position over plain HTTP, used by the apps while their WebSocket is down. */
@ApiTags('Tracking')
@ApiBearerAuth()
@Controller('bookings')
export class RealtimeController {
  constructor(private readonly realtime: RealtimeService) {}

  @Roles(UserRole.CUSTOMER, UserRole.EXPERT, UserRole.ADMIN)
  @Get(':id/location')
  location(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.realtime.snapshot(user, id);
  }

  @Roles(UserRole.EXPERT)
  @Post(':id/location')
  @HttpCode(200)
  async share(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('sub') expertUserId: string,
    @Body() dto: LocationFixDto,
  ): Promise<{ everySec: number }> {
    return { everySec: await this.realtime.recordFix(expertUserId, id, dto) };
  }
}
