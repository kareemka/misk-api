import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsString, Length } from 'class-validator';

export class RegisterDeviceDto {
  @ApiProperty({ description: 'FCM registration token of this device' })
  @IsString()
  @Length(20, 400)
  token!: string;

  @ApiProperty({ enum: ['android', 'ios'] })
  @IsIn(['android', 'ios'])
  platform!: string;
}

export class UnregisterDeviceDto {
  @ApiProperty()
  @IsString()
  @Length(20, 400)
  token!: string;
}
