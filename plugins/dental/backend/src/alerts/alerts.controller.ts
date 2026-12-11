import { Body, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { PluginController } from '@athma/plugin-sdk';
import { JwtAuthGuard, Permissions, PermissionsGuard } from '@zeal/shared-utils';
import { UuidParam } from '../common/request';
import { AlertsService } from './alerts.service';

@PluginController('dental')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @Get('patients/:patientId/alerts')
  @Permissions('dental.alert.read')
  async list(@Param('patientId', UuidParam) patientId: string) {
    return { success: true, data: await this.alerts.forPatient(patientId) };
  }

  @Post('patients/:patientId/alerts')
  @Permissions('dental.alert.write')
  async upsert(
    @Param('patientId', UuidParam) patientId: string,
    @Body() body: { code?: string; severity?: string; note?: string; active?: boolean },
  ) {
    return { success: true, data: await this.alerts.upsert(patientId, body ?? {}) };
  }

  @Patch('alerts/:id')
  @Permissions('dental.alert.write')
  async update(
    @Param('id', UuidParam) id: string,
    @Body() body: { severity?: string; note?: string | null; active?: boolean },
  ) {
    return { success: true, data: await this.alerts.update(id, body ?? {}) };
  }

  @Post('patients/:patientId/alerts/review')
  @Permissions('dental.alert.write')
  async review(
    @Param('patientId', UuidParam) patientId: string,
    @Body() body: { notes?: string; encounterId?: string },
  ) {
    return { success: true, data: await this.alerts.review(patientId, body ?? {}) };
  }

  @Get('patients/:patientId/alerts/reviews')
  @Permissions('dental.alert.read')
  async reviews(@Param('patientId', UuidParam) patientId: string) {
    return { success: true, data: await this.alerts.reviews(patientId) };
  }
}
