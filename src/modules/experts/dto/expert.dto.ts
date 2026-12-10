import { ApiProperty, ApiPropertyOptional, PartialType, PickType } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { ExpertStatus } from '../../../common/enums';
import { RegisterExpertDto } from '../../auth/dto/auth.dto';

export class UpdateExpertProfileDto extends PartialType(
  PickType(RegisterExpertDto, [
    'bio',
    'yearsOfExperience',
    'serviceIds',
    'serviceAreas',
    'hasOwnTools',
    'instagramHandle',
    'portfolioUrls',
  ] as const),
) {}

export class SetAvailabilityDto {
  @ApiProperty()
  @IsBoolean()
  isAvailable!: boolean;
}

export class ListExpertsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('4')
  serviceId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  area?: string;
}

export class AdminExpertsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ExpertStatus })
  @IsOptional()
  @IsEnum(ExpertStatus)
  status?: ExpertStatus;

  @ApiPropertyOptional({ description: 'Search by name, phone or district' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  q?: string;
}

export class RejectExpertDto {
  @ApiProperty({ example: 'يرجى إرفاق صور أوضح لأعمالج السابقة' })
  @IsString()
  @MaxLength(500)
  reason!: string;
}

/** What customers are allowed to see about an expert (no phone / ID number). */
export interface PublicExpertView {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  bio: string;
  yearsOfExperience: number;
  serviceAreas: string[];
  hasOwnTools: boolean;
  instagramHandle: string | null;
  portfolioUrls: string[];
  isAvailable: boolean;
  ratingAverage: number;
  ratingCount: number;
  completedBookings: number;
  services: { id: string; name: string; price: number; durationMinutes: number }[];
}
