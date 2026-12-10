import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsNumber, IsString, Length, Max, MaxLength, Min } from 'class-validator';

import { GOVERNORATES, IRAQ_BOUNDS } from '../../../common/enums';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CreateAddressDto {
  @ApiProperty({ example: 'البيت' })
  @Transform(trim)
  @IsString()
  @Length(2, 40, { message: 'اسم العنوان يجب أن يكون بين ٢ و ٤٠ حرفاً' })
  label!: string;

  @ApiProperty({ enum: GOVERNORATES })
  @IsIn(GOVERNORATES, { message: 'المحافظة غير مدعومة' })
  governorate!: string;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @Length(2, 80)
  area!: string;

  @ApiProperty({ description: 'Street, nearest landmark, house…' })
  @Transform(trim)
  @IsString()
  @Length(3, 300, { message: 'اكتبي عنواناً أو أقرب نقطة دالة' })
  @MaxLength(300)
  address!: string;

  @ApiProperty()
  @Type(() => Number)
  @IsNumber()
  @Min(IRAQ_BOUNDS.minLat)
  @Max(IRAQ_BOUNDS.maxLat)
  latitude!: number;

  @ApiProperty()
  @Type(() => Number)
  @IsNumber()
  @Min(IRAQ_BOUNDS.minLng)
  @Max(IRAQ_BOUNDS.maxLng)
  longitude!: number;
}

export class UpdateAddressDto extends PartialType(CreateAddressDto) {}

export class AddressView {
  @ApiPropertyOptional() id!: string;
  label!: string;
  governorate!: string;
  area!: string;
  address!: string;
  latitude!: number;
  longitude!: number;
  isDefault!: boolean;
}
