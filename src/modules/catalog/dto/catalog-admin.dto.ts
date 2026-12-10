import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CreateCategoryDto {
  @ApiProperty({ example: 'المكياج' })
  @Transform(trim)
  @IsString()
  @Length(2, 80, { message: 'اسم الاختصاص يجب أن يكون بين ٢ و ٨٠ حرفاً' })
  name!: string;

  @ApiPropertyOptional({ example: 'brush', description: 'Material icon name' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  icon?: string;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000)
  sortOrder?: number;
}

export class UpdateCategoryDto extends PartialType(CreateCategoryDto) {
  @ApiPropertyOptional({ description: 'false = temporarily hidden from the apps' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateServiceDto {
  @ApiProperty()
  @IsUUID('4')
  categoryId!: string;

  @ApiProperty({ example: 'مكياج سهرة' })
  @Transform(trim)
  @IsString()
  @Length(2, 120, { message: 'اسم الخدمة يجب أن يكون بين ٢ و ١٢٠ حرفاً' })
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(600)
  description?: string;

  @ApiProperty({ example: 35000, description: 'Price in Iraqi dinars' })
  @Type(() => Number)
  @IsInt({ message: 'السعر يجب أن يكون رقماً صحيحاً' })
  @Min(0, { message: 'السعر لا يمكن أن يكون سالباً' })
  @Max(50_000_000)
  price!: number;

  @ApiPropertyOptional({ example: 60 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(5)
  @Max(720)
  durationMinutes?: number;
}

export class UpdateServiceDto extends PartialType(CreateServiceDto) {
  @ApiPropertyOptional({ description: 'false = temporarily unavailable for booking' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
