import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { AuthUser, CurrentUser, Roles } from '../../common/decorators/auth.decorators';
import { Paginated, PaginationQueryDto } from '../../common/dto/pagination.dto';
import { UserRole } from '../../common/enums';
import { BookingsService } from './bookings.service';
import {
  BookingView,
  CancelBookingDto,
  CreateBookingDto,
  ListBookingsQueryDto,
  RateBookingDto,
  ReorderBookingDto,
} from './dto/booking.dto';

@ApiTags('Bookings')
@ApiBearerAuth()
@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Roles(UserRole.CUSTOMER)
  @Post()
  create(
    @CurrentUser('sub') customerId: string,
    @Body() dto: CreateBookingDto,
  ): Promise<BookingView> {
    return this.bookings.create(customerId, dto);
  }

  /** Customer: her bookings. Expert: bookings assigned to her. */
  @Roles(UserRole.CUSTOMER, UserRole.EXPERT)
  @Get('me')
  mine(
    @CurrentUser() user: AuthUser,
    @Query() query: ListBookingsQueryDto,
  ): Promise<Paginated<BookingView>> {
    return this.bookings.listMine(user, query);
  }

  /** Expert: ratings and reviews customers left for her. */
  @Roles(UserRole.EXPERT)
  @Get('reviews/me')
  myReviews(@CurrentUser('sub') expertUserId: string, @Query() query: PaginationQueryDto) {
    return this.bookings.reviewsFor(expertUserId, query);
  }

  /** Expert: requests currently offered to her by the automatic search (answer within the time limit). */
  @Roles(UserRole.EXPERT)
  @Get('offers/me')
  offers(@CurrentUser('sub') expertUserId: string) {
    return this.bookings.offersFor(expertUserId);
  }

  @Roles(UserRole.EXPERT)
  @Post('offers/:offerId/accept')
  acceptOffer(
    @Param('offerId', ParseUUIDPipe) offerId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<BookingView> {
    return this.bookings.acceptOffer(offerId, user);
  }

  @Roles(UserRole.EXPERT)
  @Post('offers/:offerId/decline')
  async declineOffer(
    @Param('offerId', ParseUUIDPipe) offerId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<{ ok: true }> {
    await this.bookings.declineOffer(offerId, user);
    return { ok: true };
  }

  @Get(':id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<BookingView> {
    return this.bookings.findView(id, user);
  }

  @Roles(UserRole.CUSTOMER)
  @Patch(':id/cancel')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CancelBookingDto,
  ): Promise<BookingView> {
    return this.bookings.cancel(id, user, dto);
  }

  @Roles(UserRole.CUSTOMER)
  @Post(':id/rating')
  rate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: RateBookingDto,
  ): Promise<BookingView> {
    return this.bookings.rate(id, user, dto);
  }

  @Roles(UserRole.EXPERT)
  @Patch(':id/accept')
  accept(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<BookingView> {
    return this.bookings.expertAction(id, user, 'accept');
  }

  @Roles(UserRole.EXPERT)
  @Patch(':id/reject')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<BookingView> {
    return this.bookings.expertAction(id, user, 'reject');
  }

  @Roles(UserRole.CUSTOMER)
  @Post(':id/reorder')
  reorder(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('sub') customerId: string,
    @Body() dto: ReorderBookingDto,
  ): Promise<BookingView> {
    return this.bookings.reorder(id, customerId, dto);
  }

  /** Expert: leaving for the customer (starts live tracking). */
  @Roles(UserRole.EXPERT)
  @Patch(':id/depart')
  depart(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<BookingView> {
    return this.bookings.expertAction(id, user, 'depart');
  }

  @Roles(UserRole.EXPERT)
  @Patch(':id/arrive')
  arrive(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<BookingView> {
    return this.bookings.expertAction(id, user, 'arrive');
  }

  @Roles(UserRole.EXPERT)
  @Patch(':id/start')
  start(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<BookingView> {
    return this.bookings.expertAction(id, user, 'start');
  }

  @Roles(UserRole.EXPERT)
  @Patch(':id/complete')
  complete(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<BookingView> {
    return this.bookings.expertAction(id, user, 'complete');
  }
}
