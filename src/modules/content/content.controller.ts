import { Controller, Get, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { CurrentUser, Public } from '../../common/decorators/auth.decorators';
import { UserRole } from '../../common/enums';
import { ContentService } from './content.service';
import { SupportInfo } from './dto/content.dto';
import { Faq } from './faq.entity';
import { SitePage } from './site-page.entity';

/** Texts the apps show (help centre, about, policies). Written in the dashboard. */
@ApiTags('Content')
@Controller('content')
export class ContentController {
  constructor(private readonly content: ContentService) {}

  /** Only the questions meant for the caller's role (customer or expert). */
  @ApiBearerAuth()
  @Get('faqs')
  faqs(@CurrentUser('role') role: UserRole): Promise<Faq[]> {
    return this.content.listFaqs(role);
  }

  @Public()
  @Get('support')
  support(): Promise<SupportInfo> {
    return this.content.support();
  }

  /** `about`, `terms` or `privacy`. */
  @Public()
  @Get('pages/:key')
  page(@Param('key') key: string): Promise<SitePage> {
    return this.content.page(key);
  }
}
