import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { AuthUser, CurrentUser } from '../../common/decorators/auth.decorators';
import { Paginated } from '../../common/dto/pagination.dto';
import { NotificationsQueryDto, NotificationView } from './dto/notification.dto';
import { NotificationCentreService } from './notification-centre.service';

/** The notification centre. Open to every signed-in role, each sees only her own lines. */
@ApiTags('Notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly centre: NotificationCentreService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query() query: NotificationsQueryDto,
  ): Promise<Paginated<NotificationView>> {
    return this.centre.list(user.sub, query);
  }

  @Get('unread-count')
  async unread(@CurrentUser() user: AuthUser): Promise<{ count: number }> {
    return { count: await this.centre.unreadCount(user.sub) };
  }

  @Post('read-all')
  @HttpCode(204)
  readAll(@CurrentUser() user: AuthUser): Promise<void> {
    return this.centre.markAllRead(user.sub);
  }

  @Post(':id/read')
  @HttpCode(204)
  read(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.centre.markRead(user.sub, id);
  }
}
