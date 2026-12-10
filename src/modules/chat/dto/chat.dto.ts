import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class SendMessageDto {
  @ApiProperty({ maxLength: 1000 })
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  body!: string;
}

export interface ChatMessageView {
  id: string;
  bookingId: string;
  senderId: string;
  body: string;
  createdAt: Date;
}

export interface ChatView {
  /** False once the booking is over (or before an expert is assigned): nothing can be sent or read. */
  open: boolean;
  messages: ChatMessageView[];
}
