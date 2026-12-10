import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Admin } from '../modules/admins/admin.entity';
import { User } from '../modules/users/user.entity';
import { AuditLog } from './audit-log.entity';
import { AuditService } from './audit.service';
import { RedisThrottlerStorage } from './redis-throttler.storage';
import { SessionService } from './session.service';

/** Cross-cutting security services available everywhere. */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([User, Admin, AuditLog])],
  providers: [SessionService, AuditService, RedisThrottlerStorage],
  exports: [SessionService, AuditService, RedisThrottlerStorage],
})
export class SecurityModule {}
