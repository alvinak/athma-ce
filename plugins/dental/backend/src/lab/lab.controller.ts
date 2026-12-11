import { BadRequestException, Body, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { PluginController } from '@athma/plugin-sdk';
import { JwtAuthGuard, Permissions, PermissionsGuard } from '@zeal/shared-utils';
import { BillingService } from '../billing/billing.service';
import { callerHeaders } from '../common/core-api.client';
import { hasPermission, tenantId, UuidParam } from '../common/request';
import { LAB_MATERIALS, LAB_SHADES, LAB_STATUSES, LAB_WORK_TYPES } from '../rules/lab';
import { InvalidPagingError, parsePaging } from '../rules/pagination';
import { LabService } from './lab.service';

@PluginController('dental')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class LabController {
  constructor(private readonly lab: LabService, private readonly billing: BillingService) {}

  @Get('lab/reference')
  @Permissions('dental.lab.read')
  reference() {
    return { success: true, data: { workTypes: LAB_WORK_TYPES, materials: LAB_MATERIALS, shades: LAB_SHADES, statuses: LAB_STATUSES } };
  }

  @Get('lab/vendors')
  @Permissions('dental.lab.read')
  async vendors(@Query('includeInactive') includeInactive?: string) {
    return { success: true, data: await this.lab.vendors(includeInactive === 'true') };
  }

  @Post('lab/vendors')
  @Permissions('dental.lab.write')
  async createVendor(@Body() body: Record<string, unknown>) {
    return { success: true, data: await this.lab.createVendor(body ?? {}) };
  }

  @Patch('lab/vendors/:id')
  @Permissions('dental.lab.write')
  async updateVendor(@Param('id', UuidParam) id: string, @Body() body: Record<string, unknown>) {
    return { success: true, data: await this.lab.updateVendor(id, body ?? {}) };
  }

  @Get('lab-cases')
  @Permissions('dental.lab.read')
  async worklist(@Query() q: { status?: string; vendorId?: string; overdue?: string; search?: string; page?: string; limit?: string }) {
    let paging;
    try { paging = parsePaging(q?.page, q?.limit, 25); } catch (e) {
      if (e instanceof InvalidPagingError) throw new BadRequestException(e.message);
      throw e;
    }
    return { success: true, data: await this.lab.worklist(q ?? {}, paging) };
  }

  @Get('patients/:patientId/lab-cases')
  @Permissions('dental.lab.read')
  async listForPatient(@Param('patientId', UuidParam) patientId: string) {
    return { success: true, data: await this.lab.listForPatient(patientId) };
  }

  @Post('patients/:patientId/lab-cases')
  @Permissions('dental.lab.write')
  async create(@Param('patientId', UuidParam) patientId: string, @Body() body: Record<string, unknown>) {
    return { success: true, data: await this.lab.create(patientId, body ?? {}) };
  }

  @Get('lab-cases/:id')
  @Permissions('dental.lab.read')
  async get(@Param('id', UuidParam) id: string) {
    return { success: true, data: await this.lab.get(id) };
  }

  @Patch('lab-cases/:id')
  @Permissions('dental.lab.write')
  async update(@Param('id', UuidParam) id: string, @Body() body: Record<string, unknown>) {
    return { success: true, data: await this.lab.update(id, body ?? {}) };
  }

  @Post('lab-cases/:id/send')
  @Permissions('dental.lab.write')
  async send(@Param('id', UuidParam) id: string) {
    return { success: true, data: await this.lab.act(id, 'send', {}) };
  }

  /** Records the work as received and, for callers who may post charges, posts the lab fee. */
  @Post('lab-cases/:id/receive')
  @Permissions('dental.lab.write')
  async receive(@Param('id', UuidParam) id: string, @Req() req: any) {
    const received = await this.lab.act(id, 'receive', {});
    if (Number(received.labFeeMinor) > 0 && hasPermission(req, 'dental.billing.post')) {
      try {
        await this.billing.postLabFee(id, callerHeaders(req, tenantId()));
      } catch {
        // Recorded on the case as failed; retried with POST lab-cases/:id/post-charge.
      }
      return { success: true, data: await this.lab.get(id) };
    }
    return { success: true, data: received };
  }

  @Post('lab-cases/:id/try-in')
  @Permissions('dental.lab.write')
  async tryIn(@Param('id', UuidParam) id: string) {
    return { success: true, data: await this.lab.act(id, 'try_in', {}) };
  }

  @Post('lab-cases/:id/fit')
  @Permissions('dental.lab.write')
  async fit(@Param('id', UuidParam) id: string) {
    return { success: true, data: await this.lab.act(id, 'fit', {}) };
  }

  @Post('lab-cases/:id/remake')
  @Permissions('dental.lab.write')
  async remake(@Param('id', UuidParam) id: string, @Body() body: Record<string, unknown>) {
    return { success: true, data: await this.lab.remake(id, body ?? {}) };
  }

  @Post('lab-cases/:id/cancel')
  @Permissions('dental.lab.write')
  async cancel(@Param('id', UuidParam) id: string, @Body() body: { reason?: string }) {
    return { success: true, data: await this.lab.act(id, 'cancel', body ?? {}) };
  }

  @Post('lab-cases/:id/post-charge')
  @Permissions('dental.billing.post')
  async postCharge(@Param('id', UuidParam) id: string, @Req() req: any) {
    await this.billing.postLabFee(id, callerHeaders(req, tenantId()));
    return { success: true, data: await this.lab.get(id) };
  }
}
