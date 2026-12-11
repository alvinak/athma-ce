import { Body, Delete, Get, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { PluginController } from '@athma/plugin-sdk';
import { JwtAuthGuard, Permissions, PermissionsGuard } from '@zeal/shared-utils';
import { facilityId, requireUuid, UuidParam } from '../common/request';
import { PerioService } from './perio.service';

@PluginController('dental')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class PerioController {
  constructor(private readonly perio: PerioService) {}

  @Get('patients/:patientId/perio-exams')
  @Permissions('dental.perio.read')
  async list(@Param('patientId', UuidParam) patientId: string) {
    return { success: true, data: await this.perio.list(patientId) };
  }

  @Post('patients/:patientId/perio-exams')
  @Permissions('dental.perio.write')
  async create(
    @Param('patientId', UuidParam) patientId: string,
    @Body() body: { encounterId?: string; examDate?: string; notes?: string },
    @Req() req: any,
  ) {
    return { success: true, data: await this.perio.create(patientId, body ?? {}, facilityId(req)) };
  }

  @Get('patients/:patientId/perio-exams/compare')
  @Permissions('dental.perio.read')
  async compare(@Param('patientId', UuidParam) patientId: string, @Query('from') from?: string, @Query('to') to?: string) {
    return { success: true, data: await this.perio.compare(patientId, requireUuid(from, 'from'), requireUuid(to, 'to')) };
  }

  @Get('perio-exams/:id')
  @Permissions('dental.perio.read')
  async get(@Param('id', UuidParam) id: string) {
    return { success: true, data: await this.perio.get(id) };
  }

  @Patch('perio-exams/:id')
  @Permissions('dental.perio.write')
  async update(@Param('id', UuidParam) id: string, @Body() body: { examDate?: string; notes?: string | null }) {
    return { success: true, data: await this.perio.update(id, body ?? {}) };
  }

  @Put('perio-exams/:id/sites')
  @Permissions('dental.perio.write')
  async sites(@Param('id', UuidParam) id: string, @Body() body: { sites?: Array<Record<string, unknown>> }, @Req() req: any) {
    return { success: true, data: await this.perio.saveSites(id, body ?? {}, facilityId(req)) };
  }

  @Put('perio-exams/:id/teeth')
  @Permissions('dental.perio.write')
  async teeth(@Param('id', UuidParam) id: string, @Body() body: { teeth?: Array<Record<string, unknown>> }, @Req() req: any) {
    return { success: true, data: await this.perio.saveTeeth(id, body ?? {}, facilityId(req)) };
  }

  @Post('perio-exams/:id/finalize')
  @Permissions('dental.perio.write')
  async finalize(@Param('id', UuidParam) id: string, @Req() req: any) {
    return { success: true, data: await this.perio.finalize(id, facilityId(req)) };
  }

  @Delete('perio-exams/:id')
  @Permissions('dental.perio.write')
  async remove(@Param('id', UuidParam) id: string) {
    return { success: true, data: await this.perio.remove(id) };
  }
}
