import { Body, Get, Logger, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { PluginController } from '@athma/plugin-sdk';
import { JwtAuthGuard, Permissions, PermissionsGuard } from '@zeal/shared-utils';
import { callerHeaders } from '../common/core-api.client';
import { DentalSettings } from '../common/dental-settings';
import { facilityId, hasPermission, tenantId, UuidParam } from '../common/request';
import { BillingService } from '../billing/billing.service';
import { RecallsService } from '../scheduling/recalls.service';
import { DENTAL_DIAGNOSES } from '../rules/diagnoses';
import { CANAL_NAMES, MATERIAL_KINDS, OBTURATION_METHODS } from '../rules/procedures';
import { DiagnosesService } from './diagnoses.service';
import { ProceduresService } from './procedures.service';

@PluginController('dental')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ClinicalController {
  private readonly logger = new Logger('DentalClinical');

  constructor(
    private readonly diagnoses: DiagnosesService,
    private readonly procedures: ProceduresService,
    private readonly billing: BillingService,
    private readonly settings: DentalSettings,
    private readonly recalls: RecallsService,
  ) {}

  @Get('clinical/reference')
  @Permissions('dental.clinical.read')
  reference() {
    return {
      success: true,
      data: { diagnoses: DENTAL_DIAGNOSES, materialKinds: MATERIAL_KINDS, canals: CANAL_NAMES, obturationMethods: OBTURATION_METHODS },
    };
  }

  // ─── Diagnoses ────────────────────────────────────────────────────────────

  @Get('patients/:patientId/diagnoses')
  @Permissions('dental.clinical.read')
  async listDiagnoses(
    @Param('patientId', UuidParam) patientId: string,
    @Query() q: { encounterId?: string; tooth?: string; status?: string },
  ) {
    return { success: true, data: await this.diagnoses.list(patientId, q ?? {}) };
  }

  @Post('patients/:patientId/diagnoses')
  @Permissions('dental.clinical.write')
  async addDiagnosis(@Param('patientId', UuidParam) patientId: string, @Body() body: Record<string, unknown>, @Req() req: any) {
    return { success: true, data: await this.diagnoses.create(patientId, body ?? {}, callerHeaders(req, tenantId())) };
  }

  @Patch('diagnoses/:id')
  @Permissions('dental.clinical.write')
  async updateDiagnosis(@Param('id', UuidParam) id: string, @Body() body: Record<string, unknown>) {
    return { success: true, data: await this.diagnoses.update(id, body ?? {}) };
  }

  @Post('diagnoses/:id/entered-in-error')
  @Permissions('dental.clinical.write')
  async diagnosisError(@Param('id', UuidParam) id: string, @Body() body: { reason?: string }, @Req() req: any) {
    return { success: true, data: await this.diagnoses.enteredInError(id, body?.reason, callerHeaders(req, tenantId())) };
  }

  // ─── Procedures ───────────────────────────────────────────────────────────

  @Get('patients/:patientId/procedures')
  @Permissions('dental.clinical.read')
  async listProcedures(
    @Param('patientId', UuidParam) patientId: string,
    @Query() q: { encounterId?: string; status?: string; tooth?: string },
  ) {
    return { success: true, data: await this.procedures.list(patientId, q ?? {}) };
  }

  @Get('procedures/:id')
  @Permissions('dental.clinical.read')
  async getProcedure(@Param('id', UuidParam) id: string) {
    return { success: true, data: await this.procedures.get(id) };
  }

  @Post('patients/:patientId/procedures')
  @Permissions('dental.clinical.write')
  async addProcedure(@Param('patientId', UuidParam) patientId: string, @Body() body: Record<string, unknown>, @Req() req: any) {
    return { success: true, data: await this.procedures.create(patientId, body ?? {}, callerHeaders(req, tenantId())) };
  }

  @Post('patients/:patientId/procedures/complete')
  @Permissions('dental.procedure.complete')
  async complete(@Param('patientId', UuidParam) patientId: string, @Body() body: Record<string, unknown>, @Req() req: any) {
    const caller = callerHeaders(req, tenantId());
    const done = await this.procedures.complete(patientId, body ?? {}, caller);
    // Hygiene, perio and exam procedures set the patient's next recall; a failure here never fails the completion.
    try {
      await this.recalls.afterCompletion(patientId, done, facilityId(req));
    } catch (err) {
      this.logger.warn(`Recall not updated after completion for patient ${patientId}: ${(err as Error).message}`);
    }
    // Charges are posted after the completion is saved, and only for callers who may post them;
    // a failed post is recorded on the procedure and retried from the Finance tab.
    if (hasPermission(req, 'dental.billing.post') && (await this.settings.autoPostOnComplete(tenantId(), facilityId(req)))) {
      const charges = await this.billing.postAfterCompletion(done.map((p) => p.id), caller);
      const byId = new Map(charges.map((c) => [c.id, c]));
      return { success: true, data: done.map((p) => ({ ...p, ...(byId.get(p.id) ?? {}) })) };
    }
    return { success: true, data: done };
  }

  @Post('procedures/:id/cancel')
  @Permissions('dental.clinical.write')
  async cancel(@Param('id', UuidParam) id: string, @Body() body: { reason?: string }, @Req() req: any) {
    return { success: true, data: await this.procedures.cancel(id, body?.reason, callerHeaders(req, tenantId())) };
  }
}
