import { BadRequestException, Body, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { PluginController } from '@athma/plugin-sdk';
import { JwtAuthGuard, Permissions, PermissionsGuard } from '@zeal/shared-utils';
import { InvalidPagingError, parsePaging } from '../rules/pagination';
import { ALERT_DEFINITIONS } from '../rules/medical-alerts';
import { CatalogService } from './catalog.service';
import { UuidParam } from '../common/request';

export function paging(page?: string, limit?: string, defaultLimit = 50) {
  try {
    return parsePaging(page, limit, defaultLimit);
  } catch (e) {
    if (e instanceof InvalidPagingError) throw new BadRequestException(e.message);
    throw e;
  }
}

@PluginController('dental')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('catalog/procedures')
  @Permissions('dental.catalog.read')
  async list(
    @Query('category') category?: string,
    @Query('search') search?: string,
    @Query('includeInactive') includeInactive?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const p = paging(page, limit);
    const { items, total } = await this.catalog.list({
      ...(category ? { category } : {}),
      ...(search?.trim() ? { search: search.trim() } : {}),
      includeInactive: includeInactive === 'true',
      limit: p.limit,
      offset: p.offset,
    });
    return { success: true, data: items, pagination: { page: p.page, limit: p.limit, total } };
  }

  @Get('catalog/procedures/:id')
  @Permissions('dental.catalog.read')
  async get(@Param('id', UuidParam) id: string) {
    return { success: true, data: await this.catalog.get(id) };
  }

  @Post('catalog/procedures')
  @Permissions('dental.catalog.write')
  async create(@Body() body: Record<string, unknown>) {
    return { success: true, data: await this.catalog.create(body ?? {}) };
  }

  @Put('catalog/procedures/:id')
  @Permissions('dental.catalog.write')
  async update(@Param('id', UuidParam) id: string, @Body() body: Record<string, unknown>) {
    return { success: true, data: await this.catalog.update(id, body ?? {}) };
  }

  /** Fixed lists the UI needs: procedure categories and medical alert codes. */
  @Get('catalog/reference')
  @Permissions('dental.catalog.read')
  reference() {
    return { success: true, data: { categories: this.catalog.categories(), alerts: ALERT_DEFINITIONS } };
  }
}
