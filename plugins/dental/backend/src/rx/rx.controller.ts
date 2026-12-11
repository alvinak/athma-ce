import { Body, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { PluginController } from '@athma/plugin-sdk';
import { JwtAuthGuard, Permissions, PermissionsGuard } from '@zeal/shared-utils';
import { callerHeaders } from '../common/core-api.client';
import { tenantId, UuidParam } from '../common/request';
import { RxService } from './rx.service';

@PluginController('dental')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class RxController {
  constructor(private readonly rx: RxService) {}

  @Get('rx/reference')
  @Permissions('dental.clinical.read')
  async reference() {
    return { success: true, data: await this.rx.reference() };
  }

  @Get('rx/medications')
  @Permissions('dental.clinical.read')
  async medications(@Query('search') search?: string) {
    return { success: true, data: await this.rx.medications(String(search ?? '')) };
  }

  /** Warnings the drugs would raise for this patient; nothing is saved. */
  @Post('patients/:patientId/rx/check')
  @Permissions('dental.clinical.read')
  async check(@Param('patientId', UuidParam) patientId: string, @Body() body: Record<string, unknown>) {
    return { success: true, data: await this.rx.check(patientId, body ?? {}) };
  }

  @Post('encounters/:encounterId/rx')
  @Permissions('dental.rx.write')
  async issue(@Param('encounterId', UuidParam) encounterId: string, @Body() body: Record<string, unknown>, @Req() req: any) {
    return { success: true, data: await this.rx.issue(encounterId, body ?? {}, callerHeaders(req, tenantId())) };
  }

  @Get('patients/:patientId/rx')
  @Permissions('dental.clinical.read')
  async list(@Param('patientId', UuidParam) patientId: string, @Query() q: { encounterId?: string }) {
    return { success: true, data: await this.rx.list(patientId, q ?? {}) };
  }

  @Get('rx/:id')
  @Permissions('dental.clinical.read')
  async get(@Param('id', UuidParam) id: string) {
    return { success: true, data: await this.rx.get(id) };
  }
}
