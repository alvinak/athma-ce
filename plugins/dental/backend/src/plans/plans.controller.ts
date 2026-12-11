import { Body, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { PluginController } from '@athma/plugin-sdk';
import { JwtAuthGuard, Permissions, PermissionsGuard } from '@zeal/shared-utils';
import { callerHeaders } from '../common/core-api.client';
import { facilityId, tenantId, UuidParam } from '../common/request';
import { DECISIONS, URGENCIES } from '../rules/treatment-plan';
import { PlansService } from './plans.service';

@PluginController('dental')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  @Get('plans/reference')
  @Permissions('dental.plan.read')
  reference() {
    return { success: true, data: { urgencies: URGENCIES, decisions: DECISIONS } };
  }

  /** Plans waiting for specialist approval, oldest first. */
  @Get('plans/pending-approval')
  @Permissions('dental.plan.approve')
  async pending() {
    return { success: true, data: await this.plans.pendingApproval() };
  }

  @Get('patients/:patientId/plans')
  @Permissions('dental.plan.read')
  async list(@Param('patientId', UuidParam) patientId: string, @Query() q: { status?: string; includeSuperseded?: string }) {
    return { success: true, data: await this.plans.list(patientId, q) };
  }

  @Post('patients/:patientId/plans')
  @Permissions('dental.plan.write')
  async create(@Param('patientId', UuidParam) patientId: string, @Body() body: Record<string, unknown>) {
    return { success: true, data: await this.plans.create(patientId, body ?? {}) };
  }

  @Get('plans/:id')
  @Permissions('dental.plan.read')
  async get(@Param('id', UuidParam) id: string) {
    return { success: true, data: await this.plans.get(id) };
  }

  @Patch('plans/:id')
  @Permissions('dental.plan.write')
  async update(@Param('id', UuidParam) id: string, @Body() body: Record<string, unknown>) {
    return { success: true, data: await this.plans.update(id, body ?? {}) };
  }

  @Post('plans/:id/items')
  @Permissions('dental.plan.write')
  async addItem(@Param('id', UuidParam) id: string, @Body() body: Record<string, unknown>) {
    return { success: true, data: await this.plans.addItem(id, body ?? {}) };
  }

  @Patch('plan-items/:id')
  @Permissions('dental.plan.write')
  async updateItem(@Param('id', UuidParam) id: string, @Body() body: Record<string, unknown>) {
    return { success: true, data: await this.plans.updateItem(id, body ?? {}) };
  }

  @Delete('plan-items/:id')
  @Permissions('dental.plan.write')
  async removeItem(@Param('id', UuidParam) id: string) {
    return { success: true, data: await this.plans.removeItem(id) };
  }

  @Post('plans/:id/estimate')
  @Permissions('dental.plan.write')
  async estimate(@Param('id', UuidParam) id: string, @Req() req: any) {
    return { success: true, data: await this.plans.estimate(id, callerHeaders(req, tenantId())) };
  }

  @Post('plans/:id/submit')
  @Permissions('dental.plan.write')
  async submit(@Param('id', UuidParam) id: string, @Req() req: any) {
    return { success: true, data: await this.plans.submit(id, facilityId(req)) };
  }

  @Post('plans/:id/approve')
  @Permissions('dental.plan.approve')
  async approve(@Param('id', UuidParam) id: string) {
    return { success: true, data: await this.plans.approve(id) };
  }

  @Post('plans/:id/reject')
  @Permissions('dental.plan.approve')
  async reject(@Param('id', UuidParam) id: string, @Body() body: { reason?: string }) {
    return { success: true, data: await this.plans.reject(id, body?.reason) };
  }

  @Post('plans/:id/present')
  @Permissions('dental.plan.present')
  async present(@Param('id', UuidParam) id: string) {
    return { success: true, data: await this.plans.present(id) };
  }

  @Post('plans/:id/decisions')
  @Permissions('dental.plan.present')
  async decide(@Param('id', UuidParam) id: string, @Body() body: Record<string, unknown>) {
    return { success: true, data: await this.plans.decide(id, body ?? {}) };
  }

  @Post('plan-items/:id/order')
  @Permissions('dental.clinical.write')
  async order(@Param('id', UuidParam) id: string, @Body() body: Record<string, unknown>, @Req() req: any) {
    return { success: true, data: await this.plans.orderItem(id, body ?? {}, callerHeaders(req, tenantId())) };
  }

  @Post('plans/:id/revise')
  @Permissions('dental.plan.write')
  async revise(@Param('id', UuidParam) id: string, @Body() body: { reason?: string }) {
    return { success: true, data: await this.plans.revise(id, body?.reason) };
  }

  @Post('plans/:id/cancel')
  @Permissions('dental.plan.write')
  async cancel(@Param('id', UuidParam) id: string, @Body() body: { reason?: string }) {
    return { success: true, data: await this.plans.cancel(id, body?.reason) };
  }
}
