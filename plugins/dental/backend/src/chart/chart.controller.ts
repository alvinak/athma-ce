import { Body, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { PluginController } from '@athma/plugin-sdk';
import { JwtAuthGuard, Permissions, PermissionsGuard } from '@zeal/shared-utils';
import { facilityId, UuidParam } from '../common/request';
import { CHART_CODES } from '../rules/tooth-state';
import { ChartService } from './chart.service';

@PluginController('dental')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ChartController {
  constructor(private readonly chart: ChartService) {}

  @Get('chart/codes')
  @Permissions('dental.chart.read')
  codes() {
    return { success: true, data: CHART_CODES };
  }

  @Get('patients/:patientId/chart')
  @Permissions('dental.chart.read')
  async get(@Param('patientId', UuidParam) patientId: string, @Query('asOf') asOf: string | undefined, @Req() req: any) {
    return { success: true, data: await this.chart.getChart(patientId, asOf, facilityId(req)) };
  }

  @Get('patients/:patientId/chart/history')
  @Permissions('dental.chart.read')
  async history(@Param('patientId', UuidParam) patientId: string, @Query('tooth') tooth?: string) {
    return { success: true, data: await this.chart.history(patientId, tooth) };
  }

  @Post('patients/:patientId/chart/entries')
  @Permissions('dental.chart.write')
  async add(
    @Param('patientId', UuidParam) patientId: string,
    @Body() body: { encounterId?: string; entries?: Array<Record<string, unknown>> },
  ) {
    return { success: true, data: await this.chart.addEntries(patientId, body ?? {}) };
  }

  @Post('chart/entries/:id/resolve')
  @Permissions('dental.chart.write')
  async resolve(@Param('id', UuidParam) id: string, @Body() body: { reason?: string }) {
    return { success: true, data: await this.chart.close(id, 'resolved', body?.reason) };
  }

  @Post('chart/entries/:id/entered-in-error')
  @Permissions('dental.chart.write')
  async error(@Param('id', UuidParam) id: string, @Body() body: { reason?: string }) {
    return { success: true, data: await this.chart.close(id, 'entered_in_error', body?.reason) };
  }

  @Put('patients/:patientId/chart/teeth/:tooth/status')
  @Permissions('dental.chart.write')
  async toothStatus(
    @Param('patientId', UuidParam) patientId: string,
    @Param('tooth') tooth: string,
    @Body() body: { status?: string | null },
  ) {
    return { success: true, data: await this.chart.setToothStatus(patientId, tooth, body?.status) };
  }

  @Get('patients/:patientId/chart/snapshots')
  @Permissions('dental.chart.read')
  async snapshots(@Param('patientId', UuidParam) patientId: string) {
    return { success: true, data: await this.chart.listSnapshots(patientId) };
  }

  @Post('patients/:patientId/chart/snapshots')
  @Permissions('dental.chart.write')
  async snapshot(@Param('patientId', UuidParam) patientId: string, @Body() body: { label?: string; encounterId?: string }) {
    return { success: true, data: await this.chart.createSnapshot(patientId, body ?? {}) };
  }

  @Get('patients/:patientId/chart/compare')
  @Permissions('dental.chart.read')
  async compare(@Param('patientId', UuidParam) patientId: string, @Query('from') from?: string, @Query('to') to?: string) {
    return { success: true, data: await this.chart.compare(patientId, from, to) };
  }
}
