import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Booking } from '../bookings/booking.entity';
import { BookingMessage } from './booking-message.entity';
import { ChatRead } from './chat-read.entity';
import { ChatController, ChatInboxController } from './chat.controller';
import { ChatService } from './chat.service';

@Module({
  imports: [TypeOrmModule.forFeature([BookingMessage, ChatRead, Booking])],
  controllers: [ChatController, ChatInboxController],
  providers: [ChatService],
})
export class ChatModule {}
