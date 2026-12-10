import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Admin } from '../admins/admin.entity';
import { DeviceToken } from './device-token.entity';
import { DevicesController } from './devices.controller';
import { NotificationCentreService } from './notification-centre.service';
import { AppNotification } from './notification.entity';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { PushService } from './push.service';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([DeviceToken, AppNotification, Admin])],
  controllers: [DevicesController, NotificationsController],
  providers: [PushService, NotificationCentreService, NotificationsService],
  exports: [NotificationsService, PushService],
})
export class NotificationsModule {}
