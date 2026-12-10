import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsJWT,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { GOVERNORATES, IRAQ_BOUNDS } from '../../../common/enums';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class RequestOtpDto {
  @ApiProperty({ example: '07701234567' })
  @IsString()
  @IsNotEmpty({ message: 'رقم الهاتف مطلوب' })
  phone!: string;
}

export class VerifyOtpDto extends RequestOtpDto {
  @ApiProperty({ example: '123456' })
  @IsString()
  @Matches(/^\d{4,8}$/, { message: 'رمز التحقق غير صحيح' })
  code!: string;
}

export class RefreshTokenDto {
  @ApiProperty()
  @IsJWT()
  refreshToken!: string;
}

/** Fields shared by both registration forms. */
class BaseRegisterDto {
  @ApiProperty({ description: 'Token returned by /auth/otp/verify for a new number' })
  @IsJWT()
  registrationToken!: string;

  @ApiProperty({ example: 'ريم علي' })
  @Transform(trim)
  @IsString()
  @Length(2, 80, { message: 'الاسم يجب أن يكون بين ٢ و ٨٠ حرفاً' })
  fullName!: string;

  @ApiProperty({ example: 'بغداد', enum: GOVERNORATES })
  @IsIn(GOVERNORATES, { message: 'المحافظة غير صحيحة' })
  governorate!: string;

  @ApiProperty({ example: 'المنصور', description: 'Residential area / neighbourhood, free text' })
  @Transform(trim)
  @IsString()
  @Length(2, 80, { message: 'اكتبي منطقة السكن (٢ إلى ٨٠ حرفاً)' })
  area!: string;

  @ApiProperty({ example: 33.3152, description: 'Latitude picked on the map (Iraq only)' })
  @Type(() => Number)
  @IsNumber()
  @Min(IRAQ_BOUNDS.minLat, { message: 'الموقع يجب أن يكون داخل العراق' })
  @Max(IRAQ_BOUNDS.maxLat, { message: 'الموقع يجب أن يكون داخل العراق' })
  latitude!: number;

  @ApiProperty({ example: 44.3661, description: 'Longitude picked on the map (Iraq only)' })
  @Type(() => Number)
  @IsNumber()
  @Min(IRAQ_BOUNDS.minLng, { message: 'الموقع يجب أن يكون داخل العراق' })
  @Max(IRAQ_BOUNDS.maxLng, { message: 'الموقع يجب أن يكون داخل العراق' })
  longitude!: number;

  @ApiPropertyOptional({ example: '1998-04-21' })
  @IsOptional()
  @IsDateString({}, { message: 'تاريخ الميلاد غير صحيح' })
  birthDate?: string;
}

export class RegisterCustomerDto extends BaseRegisterDto {
  @ApiPropertyOptional({ example: 'شارع ١٤ رمضان، قرب جامع الرحمن' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  address?: string;
}

export class RegisterExpertDto extends BaseRegisterDto {
  @ApiProperty({ example: 'خبيرة مكياج وشيرة بخبرة ٥ سنوات' })
  @Transform(trim)
  @IsString()
  @Length(20, 600, { message: 'النبذة يجب أن تكون بين ٢٠ و ٦٠٠ حرف' })
  bio!: string;

  @ApiProperty({ example: 5 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(40)
  yearsOfExperience!: number;

  @ApiProperty({ type: [String], description: 'Service ids the expert offers' })
  @IsArray()
  @ArrayMinSize(1, { message: 'اختاري خدمة واحدة على الأقل' })
  @ArrayMaxSize(30)
  @IsUUID('4', { each: true })
  serviceIds!: string[];

  @ApiProperty({
    type: [String],
    example: ['المنصور', 'اليرموك'],
    description: 'Suggested or typed area names',
  })
  @Transform(({ value }) =>
    Array.isArray(value)
      ? [...new Set(value.map((v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : v)))]
      : value,
  )
  @IsArray()
  @ArrayMinSize(1, { message: 'اختاري منطقة عمل واحدة على الأقل' })
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @Length(2, 80, { each: true, message: 'اسم المنطقة يجب أن يكون بين ٢ و ٨٠ حرفاً' })
  serviceAreas!: string[];

  @ApiProperty({ default: true })
  @IsBoolean()
  hasOwnTools!: boolean;

  @ApiPropertyOptional({ example: 'sara.makeup' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().replace(/^@/, '') : value))
  @Matches(/^[A-Za-z0-9._]{1,30}$/, { message: 'اسم حساب انستغرام غير صحيح' })
  instagramHandle?: string;

  @ApiPropertyOptional({ example: '199912345678' })
  @IsOptional()
  @IsString()
  @Length(6, 30)
  nationalIdNumber?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsUrl({}, { each: true })
  portfolioUrls?: string[];
}
