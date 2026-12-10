import { Body, Controller, Get, HttpCode, Post, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { CurrentUser, Public, Roles } from '../../common/decorators/auth.decorators';
import { UserRole } from '../../common/enums';
import { AdminLoginDto } from './dto/admin-login.dto';
import { AdminProfile, AdminSession, AdminsService } from './admins.service';

@ApiTags('Admin auth')
@Controller('admin/auth')
export class AdminsController {
  constructor(private readonly admins: AdminsService) {}

  /** Phone + password. No verification code is sent. */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('login')
  login(@Body() dto: AdminLoginDto): Promise<AdminSession> {
    return this.admins.login(dto.phone, dto.password);
  }

  @ApiBearerAuth()
  @Roles(UserRole.ADMIN)
  @Get('me')
  async me(@CurrentUser('sub') id: string): Promise<AdminProfile> {
    const admin = await this.admins.findById(id);
    if (!admin || !admin.isActive)
      throw new UnauthorizedException('انتهت الجلسة، سجّلي الدخول مرة ثانية');
    return this.admins.profile(admin);
  }
}
