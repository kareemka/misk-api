import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { CurrentUser, Roles } from '../../common/decorators/auth.decorators';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { UserRole } from '../../common/enums';
import { WalletService } from './wallet.service';

@ApiTags('Wallet')
@ApiBearerAuth()
@Controller('wallet')
export class WalletController {
  constructor(private readonly wallet: WalletService) {}

  /** Expert: her balance, the minimum-share rule and recent movements. */
  @Roles(UserRole.EXPERT)
  @Get('me')
  mine(@CurrentUser('sub') userId: string, @Query() query: PaginationQueryDto) {
    return this.wallet.history(userId, query);
  }
}
