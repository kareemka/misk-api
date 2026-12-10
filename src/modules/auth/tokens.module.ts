import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';

import { TokenService } from './token.service';

/** JWT signing/verification shared by user auth and admin auth. */
@Module({
  // Global so the app-wide JwtAuthGuard can inject JwtService. Secrets are passed per call.
  imports: [JwtModule.register({ global: true })],
  providers: [TokenService],
  exports: [TokenService],
})
export class TokensModule {}
