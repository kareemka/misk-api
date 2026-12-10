import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { FaqAudience } from '../faq.entity';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CreateFaqDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @Length(5, 200, { message: 'السؤال يجب أن يكون بين ٥ و ٢٠٠ حرف' })
  question!: string;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @Length(5, 4000, { message: 'الجواب يجب أن يكون بين ٥ و ٤٠٠٠ حرف' })
  answer!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  category?: string;

  @ApiPropertyOptional({ enum: FaqAudience, default: FaqAudience.ALL })
  @IsOptional()
  @IsEnum(FaqAudience)
  audience?: FaqAudience;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10_000)
  sortOrder?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateFaqDto extends PartialType(CreateFaqDto) {}

export class UpdatePageDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  title!: string;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @Length(1, 20_000)
  body!: string;
}

/** Contact details shown on the "الدعم والمساعدة" page. Empty text hides that channel. */
export class UpdateSupportDto {
  @ApiPropertyOptional({ example: '9647701234567', description: 'WhatsApp number, digits only' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/[^\d]/g, '') : value))
  @Matches(/^(\d{8,15})?$/, { message: 'رقم واتساب غير صحيح' })
  whatsapp?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/[^\d+]/g, '') : value))
  @Matches(/^(\+?\d{8,15})?$/, { message: 'رقم الهاتف غير صحيح' })
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @Matches(/^$|^[^\s@]+@[^\s@]+\.[^\s@]+$/, { message: 'البريد الإلكتروني غير صحيح' })
  email?: string;

  @ApiPropertyOptional({ example: 'يومياً من 9 صباحاً إلى 9 مساءً' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  hours?: string;

  @ApiPropertyOptional({ description: 'Short welcome line above the contact buttons' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  message?: string;
}

export interface SupportInfo {
  whatsapp: string;
  phone: string;
  email: string;
  hours: string;
  message: string;
}
