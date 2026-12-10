import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { UserStatus } from '../../../common/enums';

export class AdminUsersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Search by name, phone or district' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  q?: string;

  @ApiPropertyOptional({ enum: UserStatus })
  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;
}

export interface AdminCustomerView {
  id: string;
  fullName: string;
  phone: string;
  area: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  status: UserStatus;
  createdAt: Date;
  lastLoginAt: Date | null;
  bookingsCount: number;
}
