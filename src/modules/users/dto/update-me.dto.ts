import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  IsUrl,
  Length,
  MaxLength,
} from 'class-validator';

import { GOVERNORATES, IRAQ_BOUNDS } from '../../../common/enums';

export class UpdateMeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(2, 80)
  fullName?: string;

  @ApiPropertyOptional({ enum: GOVERNORATES })
  @IsOptional()
  @IsIn(GOVERNORATES)
  governorate?: string;

  @ApiPropertyOptional({ description: 'Residential area, free text' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(2, 80)
  area?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(IRAQ_BOUNDS.minLat)
  @Max(IRAQ_BOUNDS.maxLat)
  latitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(IRAQ_BOUNDS.minLng)
  @Max(IRAQ_BOUNDS.maxLng)
  longitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  birthDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUrl()
  avatarUrl?: string;
}
