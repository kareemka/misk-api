import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { BookingStatus, DispatchState, GOVERNORATES, RATING_TAGS } from '../../../common/enums';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateBookingDto {
  @ApiProperty()
  @IsUUID('4')
  serviceId!: string;

  @ApiPropertyOptional({
    description: 'Expert profile id. Omit to let Misk assign the best available expert.',
  })
  @IsOptional()
  @IsUUID('4')
  expertId?: string;

  @ApiProperty({ example: '2026-12-12T16:00:00+03:00' })
  @IsDateString({}, { message: 'موعد الحجز غير صحيح' })
  scheduledAt!: string;

  @ApiProperty({
    example: 'المنصور',
    description: 'Area name: one of the suggestions or typed by the user',
  })
  @Transform(trim)
  @IsString()
  @Length(2, 80, { message: 'اسم المنطقة يجب أن يكون بين ٢ و ٨٠ حرفاً' })
  area!: string;

  @ApiProperty({ example: 'شارع ١٤ رمضان، دار ١٢' })
  @Transform(trim)
  @IsString()
  @Length(5, 300, { message: 'العنوان يجب أن يكون بين ٥ و ٣٠٠ حرف' })
  address!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional({ description: 'Defaults to the governorate saved on the customer profile' })
  @IsOptional()
  @IsIn(GOVERNORATES, { message: 'المحافظة غير مدعومة حالياً' })
  governorate?: string;

  @ApiPropertyOptional({ description: 'Map point of the visit; defaults to the profile location' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;
}

export class ListBookingsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: BookingStatus })
  @IsOptional()
  @IsEnum(BookingStatus)
  status?: BookingStatus;

  @ApiPropertyOptional({ description: 'Expert: only requests she declined' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  declined?: boolean;

  @ApiPropertyOptional({ description: 'Only bookings still in progress (pending … in progress)' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  active?: boolean;
}

export class AdminBookingsQueryDto extends ListBookingsQueryDto {
  @ApiPropertyOptional({ description: 'Search by booking code, customer or expert name' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  q?: string;
}

export class AssignExpertDto {
  @ApiProperty({ description: 'Expert profile id' })
  @IsUUID('4')
  expertId!: string;
}

export class CancelBookingDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class RateBookingDto {
  @ApiProperty({ minimum: 1, maximum: 5 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  review?: string;

  @ApiPropertyOptional({ enum: RATING_TAGS, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6)
  @IsIn(RATING_TAGS, { each: true })
  tags?: string[];
}

export class ReorderBookingDto {
  @ApiProperty({ example: '2026-12-20T16:00:00+03:00' })
  @IsDateString({}, { message: 'موعد الحجز غير صحيح' })
  scheduledAt!: string;

  @ApiPropertyOptional({
    description: 'Ask the same expert again (falls back to automatic search if she is gone)',
  })
  @IsOptional()
  @IsBoolean()
  sameExpert?: boolean;
}

/** Shape returned to both apps; personal details are revealed only when needed. */
export interface BookingView {
  id: string;
  code: string;
  status: BookingStatus;
  /** 'searching' while Misk is asking nearby experts automatically. */
  dispatchState: DispatchState;
  scheduledAt: Date;
  durationMinutes: number;
  price: number;
  area: string;
  address: string;
  notes: string | null;
  cancelReason: string | null;
  rating: number | null;
  review: string | null;
  ratingTags: string[];
  /** When each stage was reached (null = not yet). */
  timeline: {
    createdAt: Date;
    confirmedAt: Date | null;
    onTheWayAt: Date | null;
    arrivedAt: Date | null;
    startedAt: Date | null;
    completedAt: Date | null;
  };
  /** Where the visit happens; hidden from experts until they have the booking. */
  location?: { governorate: string | null; latitude: number | null; longitude: number | null };
  createdAt: Date;
  service: { id: string; name: string };
  customer: { id: string; fullName: string; phone?: string };
  expert: { id: string; profileId: string | null; fullName: string; avatarUrl: string | null; phone?: string } | null;
}
