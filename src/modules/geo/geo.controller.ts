import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import { IsNumber, Max, Min } from 'class-validator';

import { IRAQ_BOUNDS } from '../../common/enums';
import { Public } from '../../common/decorators/auth.decorators';
import { GeoService } from './geo.service';

class GovernorateQueryDto {
  @Type(() => Number)
  @IsNumber()
  @Min(IRAQ_BOUNDS.minLat)
  @Max(IRAQ_BOUNDS.maxLat)
  latitude!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(IRAQ_BOUNDS.minLng)
  @Max(IRAQ_BOUNDS.maxLng)
  longitude!: number;
}

@ApiTags('geo')
@Controller('geo')
export class GeoController {
  constructor(private readonly geo: GeoService) {}

  /** Used by the apps to warn immediately when a picked point is outside the chosen governorate. */
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('governorate')
  async governorate(@Query() q: GovernorateQueryDto): Promise<{ governorate: string | null }> {
    return { governorate: await this.geo.governorateAt(q.latitude, q.longitude) };
  }
}
