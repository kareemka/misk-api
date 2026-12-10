import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AppSetting } from './app-setting.entity';
import { ContentAdminController } from './content-admin.controller';
import { ContentController } from './content.controller';
import { ContentService } from './content.service';
import { Faq } from './faq.entity';
import { SitePage } from './site-page.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Faq, SitePage, AppSetting])],
  controllers: [ContentController, ContentAdminController],
  providers: [ContentService],
})
export class ContentModule {}
