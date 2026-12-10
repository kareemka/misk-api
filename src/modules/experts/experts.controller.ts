import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { CurrentUser, Public, Roles } from '../../common/decorators/auth.decorators';
import { Paginated } from '../../common/dto/pagination.dto';
import { UserRole } from '../../common/enums';
import {
  ListExpertsQueryDto,
  PublicExpertView,
  SetAvailabilityDto,
  UpdateExpertProfileDto,
} from './dto/expert.dto';
import { ExpertProfile } from './expert-profile.entity';
import { ExpertsService } from './experts.service';

@ApiTags('Experts')
@Controller('experts')
export class ExpertsController {
  constructor(private readonly experts: ExpertsService) {}

  /** Approved experts, optionally filtered by service and district. */
  @Public()
  @Get()
  list(@Query() query: ListExpertsQueryDto): Promise<Paginated<PublicExpertView>> {
    return this.experts.listApproved(query);
  }

  @ApiBearerAuth()
  @Roles(UserRole.EXPERT)
  @Get('me/profile')
  myProfile(@CurrentUser('sub') userId: string): Promise<ExpertProfile> {
    return this.experts.findByUserId(userId);
  }

  @ApiBearerAuth()
  @Roles(UserRole.EXPERT)
  @Patch('me/profile')
  updateMyProfile(
    @CurrentUser('sub') userId: string,
    @Body() dto: UpdateExpertProfileDto,
  ): Promise<ExpertProfile> {
    return this.experts.updateMine(userId, dto);
  }

  @ApiBearerAuth()
  @Roles(UserRole.EXPERT)
  @Patch('me/availability')
  setAvailability(
    @CurrentUser('sub') userId: string,
    @Body() dto: SetAvailabilityDto,
  ): Promise<ExpertProfile> {
    return this.experts.setAvailability(userId, dto.isAvailable);
  }

  @Public()
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<PublicExpertView> {
    return this.experts.findPublic(id);
  }
}
