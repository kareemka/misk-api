import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Ip,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { CurrentUser, Roles } from '../../common/decorators/auth.decorators';
import { Paginated, PaginationQueryDto } from '../../common/dto/pagination.dto';
import { UserRole } from '../../common/enums';
import { AuditService } from '../../security/audit.service';
import { ContentService } from './content.service';
import {
  CreateFaqDto,
  SupportInfo,
  UpdateFaqDto,
  UpdatePageDto,
  UpdateSupportDto,
} from './dto/content.dto';
import { Faq } from './faq.entity';
import { SitePage } from './site-page.entity';

/** Dashboard API for the app's texts. Every change is audited. */
@ApiTags('Admin content')
@ApiBearerAuth()
@Roles(UserRole.ADMIN)
@Throttle({ default: { limit: 300, ttl: 60_000 } })
@Controller('admin/content')
export class ContentAdminController {
  constructor(
    private readonly content: ContentService,
    private readonly audit: AuditService,
  ) {}

  @Get('faqs')
  faqs(@Query() query: PaginationQueryDto): Promise<Paginated<Faq>> {
    return this.content.adminFaqs(query);
  }

  @Post('faqs')
  async createFaq(
    @CurrentUser('sub') actorId: string,
    @Body() dto: CreateFaqDto,
    @Ip() ip: string,
  ): Promise<Faq> {
    const faq = await this.content.createFaq(dto);
    await this.audit.record({ actorId, action: 'faq.create', targetId: faq.id, ip });
    return faq;
  }

  @Patch('faqs/:id')
  async updateFaq(
    @CurrentUser('sub') actorId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateFaqDto,
    @Ip() ip: string,
  ): Promise<Faq> {
    const faq = await this.content.updateFaq(id, dto);
    await this.audit.record({ actorId, action: 'faq.update', targetId: id, ip });
    return faq;
  }

  @Delete('faqs/:id')
  @HttpCode(204)
  async deleteFaq(
    @CurrentUser('sub') actorId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Ip() ip: string,
  ): Promise<void> {
    await this.content.deleteFaq(id);
    await this.audit.record({ actorId, action: 'faq.delete', targetId: id, ip });
  }

  @Get('pages')
  pages(): Promise<SitePage[]> {
    return this.content.adminPages();
  }

  @Put('pages/:key')
  async updatePage(
    @CurrentUser('sub') actorId: string,
    @Param('key') key: string,
    @Body() dto: UpdatePageDto,
    @Ip() ip: string,
  ): Promise<SitePage> {
    const page = await this.content.updatePage(key, dto);
    await this.audit.record({ actorId, action: 'page.update', targetId: key, ip });
    return page;
  }

  @Get('support')
  support(): Promise<SupportInfo> {
    return this.content.support();
  }

  @Put('support')
  async updateSupport(
    @CurrentUser('sub') actorId: string,
    @Body() dto: UpdateSupportDto,
    @Ip() ip: string,
  ): Promise<SupportInfo> {
    const info = await this.content.updateSupport(dto);
    await this.audit.record({ actorId, action: 'support.update', ip });
    return info;
  }
}
