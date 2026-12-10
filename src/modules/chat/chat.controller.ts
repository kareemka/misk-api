import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { AuthUser, CurrentUser, Roles } from '../../common/decorators/auth.decorators';
import { UserRole } from '../../common/enums';
import { ChatService } from './chat.service';
import { ChatMessageView, ChatView, SendMessageDto } from './dto/chat.dto';

/** Chat between the customer and the expert of one booking, open only while it is active. */
@ApiTags('Chat')
@ApiBearerAuth()
@Roles(UserRole.CUSTOMER, UserRole.EXPERT)
@Controller('bookings/:id/chat')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<ChatView> {
    return this.chat.list(user, id);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post()
  send(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendMessageDto,
  ): Promise<ChatMessageView> {
    return this.chat.send(user, id, dto.body);
  }

  /** The person opened the chat or saw a new message: clear its unread mark. */
  @Post('read')
  @HttpCode(204)
  read(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.chat.markRead(user, id);
  }
}

/** Unread counts for the app's badges. */
@ApiTags('Chat')
@ApiBearerAuth()
@Roles(UserRole.CUSTOMER, UserRole.EXPERT)
@Controller('chat')
export class ChatInboxController {
  constructor(private readonly chat: ChatService) {}

  @Get('unread')
  unread(@CurrentUser() user: AuthUser): Promise<Record<string, number>> {
    return this.chat.unread(user);
  }
}
