import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

import { Public } from '../../common/decorators/auth.decorators';
import { CatalogService, PublicOverview } from './catalog.service';
import { ServiceCategory } from './service-category.entity';
import { Service } from './service.entity';

@ApiTags('Catalog')
@Public()
@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('categories')
  categories(): Promise<ServiceCategory[]> {
    return this.catalog.listCategories();
  }

  /** Real counters for the home screen: completed orders, rating summary, newest review. */
  @Get('overview')
  overview(): Promise<PublicOverview> {
    return this.catalog.overview();
  }

  @Get('services/:id')
  service(@Param('id', ParseUUIDPipe) id: string): Promise<Service> {
    return this.catalog.findService(id);
  }
}
