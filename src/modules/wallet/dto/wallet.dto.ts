import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

export const ADMIN_WALLET_OPERATIONS = ['topup', 'deduction'] as const;
export type AdminWalletOperation = (typeof ADMIN_WALLET_OPERATIONS)[number];

/** One wallet operation by an admin: a top-up or a deduction (always a positive amount). */
export class AdjustWalletDto {
  @ApiProperty({ enum: ADMIN_WALLET_OPERATIONS })
  @IsIn(ADMIN_WALLET_OPERATIONS)
  type!: AdminWalletOperation;

  @ApiProperty({ example: 50000, description: 'Amount in IQD, always positive' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000_000)
  amount!: number;

  @ApiPropertyOptional({ description: 'Required for a deduction' })
  @ValidateIf((o: AdjustWalletDto) => o.type === 'deduction' || o.note !== undefined)
  @IsString()
  @Length(3, 200, { message: 'اكتبي سبب الخصم (٣ أحرف على الأقل)' })
  note?: string;

  @ApiPropertyOptional({
    description:
      'Unique id of this operation: sending it twice (double tap, retry) applies it once',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  requestId?: string;
}
