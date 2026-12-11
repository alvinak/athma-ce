import { Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { PluginController } from '@athma/plugin-sdk';
import { JwtAuthGuard, Permissions, PermissionsGuard } from '@zeal/shared-utils';
import { callerHeaders } from '../common/core-api.client';
import { tenantId, UuidParam } from '../common/request';
import { BillingService } from './billing.service';

@PluginController('dental')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  /** Posts (or retries) the RCM charge of a completed procedure. */
  @Post('procedures/:id/post-charge')
  @Permissions('dental.billing.post')
  async postProcedure(@Param('id', UuidParam) id: string, @Req() req: any) {
    return { success: true, data: await this.billing.postProcedure(id, callerHeaders(req, tenantId())) };
  }

  @Get('patients/:patientId/financial-summary')
  @Permissions('dental.billing.read')
  async summary(@Param('patientId', UuidParam) patientId: string, @Req() req: any) {
    return { success: true, data: await this.billing.financialSummary(patientId, callerHeaders(req, tenantId())) };
  }
}
