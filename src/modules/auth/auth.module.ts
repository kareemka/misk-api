import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { AdminsModule } from '../admins/admins.module';
import { ExpertsModule } from '../experts/experts.module';
import { GeoModule } from '../geo/geo.module';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { OtpService } from './otp.service';
import { ConsoleSmsSender, SmsSender, WahaSmsSender } from './sms/sms.sender';
import { TokensModule } from './tokens.module';

@Module({
  imports: [TokensModule, AdminsModule, UsersModule, GeoModule, ExpertsModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    OtpService,
    {
      // WhatsApp (WAHA) when configured, otherwise print the code to the server log.
      provide: SmsSender,
      inject: [ConfigService],
      useFactory: (config: ConfigService): SmsSender =>
        config.get<string>('waha.url') && config.get<string>('waha.apiKey')
          ? new WahaSmsSender(config)
          : new ConsoleSmsSender(),
    },
  ],
})
export class AuthModule {}
