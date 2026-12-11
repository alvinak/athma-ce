import { randomUUID } from 'crypto';
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@zeal/database-clinical';
import { ChartService } from '../chart/chart.service';
import { CoreApiClient, type CallerHeaders } from '../common/core-api.client';
import { CoreQueries } from '../common/core-queries';
import { requireUuid, rule, tenantId, userId } from '../common/request';
import { toCamel } from '../common/sql';
import type { ToothScope } from '../rules/catalog';
import { assertFdi, formatTooth } from '../rules/tooth-numbering';
import { validateBridge, validateChartEntry } from '../rules/tooth-state';
import {
  assertUniqueCanals, completionEntries, findingsTreatedBy, validateCanal, validateMaterial, validateProcedureSite,
  type CanalInput, type MaterialInput, type ProcedureSite,
} from '../rules/procedures';
import { CLOSED_ENCOUNTER } from './diagnoses.service';
import { syncPlanItems } from '../plans/plan-progress';

export interface DentalProcedure {
  id: string;
  patientId: string;
  encounterId: string;
  clinicalOrderId: string | null;
  catalogId: string;
  diagnosisId: string | null;
  planItemId: string | null;
  appointmentId: string | null;
  code: string;
  name: string;
  teeth: number[];
  surfaces: string;
  quadrant: number | null;
  arch: string | null;
  status: 'ordered' | 'completed' | 'cancelled';
  notes: string | null;
  performedBy: string | null;
  completedAt: string | null;
  completedBy: string | null;
  completionNotes: string | null;
  chartEntryIds: string[];
  orderSynced: boolean;
  chargeId: string | null;
  chargeStatus: string;
  chargeError: string | null;
  chargeAmountMinor: number | null;
  chargeCurrency: string | null;
  chargedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  category: string | null;
  requiresLotCapture: boolean | null;
  requiresLab: boolean | null;
  resultingCondition: string | null;
}

/** Procedure columns plus the catalogue facts the UI needs at completion (category, lot capture, charted result). */
const SELECT = `SELECT p.id, p.patient_id, p.encounter_id, p.clinical_order_id, p.catalog_id, p.diagnosis_id, p.plan_item_id,
  p.appointment_id, p.code, p.name, p.teeth, p.surfaces, p.quadrant, p.arch, p.status, p.notes, p.performed_by, p.completed_at,
  p.completed_by, p.completion_notes, p.chart_entry_ids, p.order_synced, p.charge_id, p.charge_status, p.charge_error, p.charge_amount_minor,
  p.charge_currency, p.charged_at, p.created_by, p.created_at,
  p.updated_at, c.category, c.requires_lot_capture, c.requires_lab, c.resulting_condition
  FROM plugin_dental.procedures p LEFT JOIN plugin_dental.procedure_catalog c ON c.id = p.catalog_id AND c.tenant_id = p.tenant_id`;

interface CatalogRow {
  id: string; code: string; name: string; category: string; toothScope: ToothScope; requiresSurfaces: boolean;
  resultingCondition: string | null; requiresLotCapture: boolean; baseMinutes: number; perToothMinutes: number; active: boolean;
}

/** Where a procedure is done, as text for core orders and lists. */
export function siteText(site: ProcedureSite): string {
  if (site.teeth.length) {
    const t = site.teeth.map((x) => formatTooth(x, 'FDI')).join(', ');
    return `Tooth ${t}${site.surfaces ? ` ${site.surfaces}` : ''}`;
  }
  if (site.quadrant) return `Quadrant ${site.quadrant}`;
  if (site.arch) return `${site.arch === 'upper' ? 'Upper' : 'Lower'} arch`;
  return 'Whole mouth';
}

/**
 * Dental procedures. Ordering creates a core procedure order
 * (POST /clinical-orders, code system LOCAL with the D-code) so it shows in the
 * encounter's orders; completing marks that order completed, charts the
 * result, resolves the findings it treats and stores materials and canals.
 * Charge posting is added with billing.
 */
@Injectable()
export class ProceduresService {
  private readonly logger = new Logger('DentalProcedures');

  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreQueries,
    private readonly api: CoreApiClient,
    private readonly chart: ChartService,
  ) {}

  private async catalogEntry(by: { id?: unknown; code?: unknown }): Promise<CatalogRow> {
    const byId = by.id !== undefined && by.id !== null && by.id !== '';
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT id, code, name, category, tooth_scope, requires_surfaces, resulting_condition, requires_lot_capture,
              base_minutes, per_tooth_minutes, active
         FROM plugin_dental.procedure_catalog WHERE tenant_id = $1::uuid AND ${byId ? 'id = $2::uuid' : 'code = $2'}`,
      tenantId(), byId ? requireUuid(by.id, 'catalogId') : String(by.code ?? '').trim().toUpperCase(),
    );
    if (!rows[0]) throw new BadRequestException('Unknown procedure: give a catalogId or code from the procedure catalogue');
    return toCamel<CatalogRow>(rows[0]);
  }

  async list(patientId: string, q: { encounterId?: string; status?: string; tooth?: string }): Promise<DentalProcedure[]> {
    await this.core.getPatient(tenantId(), patientId);
    const params: unknown[] = [tenantId(), patientId];
    const where = ['p.tenant_id = $1::uuid', 'p.patient_id = $2::uuid'];
    if (q.encounterId) { params.push(requireUuid(q.encounterId, 'encounterId')); where.push(`p.encounter_id = $${params.length}::uuid`); }
    if (q.tooth) { params.push(rule(() => assertFdi(q.tooth))); where.push(`$${params.length} = ANY(p.teeth)`); }
    if (q.status) {
      if (!['ordered', 'completed', 'cancelled'].includes(q.status)) throw new BadRequestException('status must be ordered, completed or cancelled');
      params.push(q.status); where.push(`p.status = $${params.length}`);
    }
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `${SELECT} WHERE ${where.join(' AND ')} ORDER BY p.created_at DESC LIMIT 500`,
      ...params,
    );
    return rows.map((r) => toCamel<DentalProcedure>(r));
  }

  private async row(id: string): Promise<DentalProcedure> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `${SELECT} WHERE p.id = $1::uuid AND p.tenant_id = $2::uuid`, id, tenantId(),
    );
    if (!rows[0]) throw new NotFoundException('Procedure not found');
    return toCamel<DentalProcedure>(rows[0]);
  }

  /** One procedure with its materials and canals. */
  async get(id: string) {
    const proc = await this.row(id);
    const [materials, canals] = await Promise.all([
      this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
        `SELECT id, kind, manufacturer, product, lot_number, serial_number, to_char(expiry_date, 'YYYY-MM-DD') AS expiry_date, tooth, notes, created_at
           FROM plugin_dental.material_usages WHERE tenant_id = $1::uuid AND procedure_id = $2::uuid ORDER BY created_at`,
        tenantId(), id,
      ),
      this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
        `SELECT id, tooth, canal, working_length_mm::float8 AS working_length_mm, reference_point, master_apical_file, taper, obturation, notes
           FROM plugin_dental.endo_canals WHERE tenant_id = $1::uuid AND procedure_id = $2::uuid ORDER BY tooth, canal`,
        tenantId(), id,
      ),
    ]);
    return { ...proc, materials: materials.map((m) => toCamel(m)), canals: canals.map((c) => toCamel(c)) };
  }

  /**
   * Orders a procedure. `planItemId` is set (internally) when the procedure is
   * ordered from an accepted treatment plan item; the item is linked by the caller.
   */
  async create(patientId: string, body: Record<string, unknown>, caller: CallerHeaders, opts: { planItemId?: string } = {}): Promise<DentalProcedure> {
    await this.core.getPatient(tenantId(), patientId);
    const encounterId = requireUuid(body?.encounterId, 'encounterId');
    const encounter = await this.core.getEncounterOfPatient(tenantId(), patientId, encounterId);
    if (CLOSED_ENCOUNTER.has(encounter.status)) throw new BadRequestException(`The encounter is ${encounter.status}`);
    const entry = await this.catalogEntry({ id: body?.catalogId, code: body?.code });
    if (!entry.active) throw new BadRequestException(`${entry.code} is inactive in the catalogue`);
    const site = rule(() => validateProcedureSite(entry, body));
    let diagnosis: { id: string; label: string; icdCode: string } | null = null;
    if (body?.diagnosisId) {
      const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string; label: string; icd_code: string; patient_id: string; status: string }>>(
        'SELECT id, label, icd_code, patient_id, status FROM plugin_dental.diagnoses WHERE id = $1::uuid AND tenant_id = $2::uuid',
        requireUuid(body.diagnosisId, 'diagnosisId'), tenantId(),
      );
      const d = rows[0];
      if (!d || d.patient_id !== patientId || d.status === 'entered_in_error') throw new BadRequestException('diagnosisId is not a diagnosis of this patient');
      diagnosis = { id: d.id, label: d.label, icdCode: d.icd_code };
    }
    const staffId = body?.staffId ? requireUuid(body.staffId, 'staffId') : encounter.primaryStaffId;
    if (!staffId) throw new BadRequestException('The encounter has no clinician; pass staffId');
    const notes = body?.notes ? String(body.notes).trim().slice(0, 2000) || null : null;
    const where = siteText(site);

    const order = await this.api.request<{ id: string }>(caller, 'POST', '/clinical-orders', {
      encounterId, patientId,
      orderType: 'procedure', orderCode: entry.code, codeSystem: 'LOCAL', orderName: `${entry.name} (${where})`,
      priority: body?.priority === 'urgent' || body?.priority === 'stat' ? body.priority : 'routine',
      clinicalIndication: diagnosis ? `${diagnosis.icdCode} ${diagnosis.label}` : undefined,
      specialInstructions: notes ?? undefined,
      orderedBy: staffId,
      procedureDetails: [{
        procedureCode: entry.code, codeSystem: 'LOCAL', procedureName: entry.name, procedureCategory: entry.category,
        bodySystem: 'dental', estimatedDurationMinutes: entry.baseMinutes + entry.perToothMinutes * Math.max(0, site.teeth.length - 1),
        notes: where,
      }],
    });
    try {
      const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
        `INSERT INTO plugin_dental.procedures
           (id, tenant_id, patient_id, encounter_id, clinical_order_id, catalog_id, diagnosis_id, code, name, teeth, surfaces, quadrant, arch,
            status, notes, plan_item_id, created_by, updated_by, created_at, updated_at)
         VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid, $7, $8, $9::smallint[], $10, $11, $12,
                 'ordered', $13, $15::uuid, $14::uuid, $14::uuid, NOW(), NOW())
         RETURNING id`,
        tenantId(), patientId, encounterId, order?.id ?? null, entry.id, diagnosis?.id ?? null, entry.code, entry.name,
        site.teeth, site.surfaces, site.quadrant, site.arch, notes, userId(), opts.planItemId ?? null,
      );
      return this.row(rows[0]!.id);
    } catch (err) {
      if (order?.id) {
        await this.api.request(caller, 'POST', `/clinical-orders/${order.id}/cancel`).catch((e) =>
          this.logger.error(`Could not cancel core order ${order.id} after a failed insert: ${(e as Error).message}`));
      }
      throw err;
    }
  }

  /**
   * Completes one or more procedures of a patient together (bridge parts must
   * be completed together). For each: validates materials and canals, marks
   * the core order completed, then in one transaction charts the results,
   * resolves treated findings and stores materials and canals. Safe to retry:
   * a core order that is already completed is left as it is.
   */
  async complete(patientId: string, body: Record<string, unknown>, caller: CallerHeaders) {
    await this.core.getPatient(tenantId(), patientId);
    const items = Array.isArray(body?.items) ? (body.items as Array<Record<string, unknown>>) : [];
    if (!items.length) throw new BadRequestException('items must list the procedures to complete');
    if (items.length > 32) throw new BadRequestException('At most 32 procedures at once');
    const performedBy = body?.performedBy ? requireUuid(body.performedBy, 'performedBy') : null;
    const now = new Date();

    const prepared: Array<{
      proc: DentalProcedure; results: Array<{ tooth: number; code: string; surfaces: string }>;
      materials: MaterialInput[]; canals: CanalInput[]; notes: string | null;
    }> = [];
    const seen = new Set<string>();
    for (const item of items) {
      const id = requireUuid(item?.procedureId, 'procedureId');
      if (seen.has(id)) throw new BadRequestException('A procedure is listed twice');
      seen.add(id);
      const proc = await this.row(id);
      if (proc.patientId !== patientId) throw new NotFoundException('Procedure not found');
      if (proc.status !== 'ordered') throw new BadRequestException(`${proc.code} on ${proc.teeth.join(', ') || 'the mouth'} is already ${proc.status}`);
      const entry = await this.catalogEntry({ id: proc.catalogId });
      const materials = (Array.isArray(item.materials) ? item.materials : []).map((m) =>
        rule(() => validateMaterial(m as Record<string, unknown>, now)));
      if (materials.some((m) => m.tooth !== null && !proc.teeth.includes(m.tooth))) {
        throw new BadRequestException('A material is recorded on a tooth that is not part of the procedure');
      }
      if (entry.requiresLotCapture && !materials.some((m) => m.lotNumber || m.serialNumber)) {
        throw new BadRequestException(`${entry.name} needs the lot or serial number of the material used`);
      }
      const canals = (Array.isArray(item.canals) ? item.canals : []).map((c) =>
        rule(() => validateCanal(c as Record<string, unknown>, proc.teeth)));
      rule(() => assertUniqueCanals(canals));
      const results = rule(() => completionEntries({ teeth: proc.teeth, surfaces: proc.surfaces, resultingCondition: entry.resultingCondition })
        .map((r) => validateChartEntry(r)));
      const notes = item.notes ? String(item.notes).trim().slice(0, 2000) || null : null;
      prepared.push({ proc, results, materials, canals, notes });
    }
    rule(() => validateBridge(prepared.flatMap((p) => p.results)));
    const present = await this.chart.presentEntries(patientId);

    // Core first: if core refuses, nothing changes here and the user can retry.
    for (const p of prepared) {
      if (!p.proc.clinicalOrderId) continue;
      const status = await this.core.clinicalOrderStatus(tenantId(), p.proc.clinicalOrderId);
      if (status === null) throw new BadRequestException(`The core order for ${p.proc.code} no longer exists`);
      if (status === 'cancelled') throw new BadRequestException(`The core order for ${p.proc.code} was cancelled`);
      if (status !== 'completed') {
        await this.api.request(caller, 'PATCH', `/clinical-orders/${p.proc.clinicalOrderId}`, { status: 'completed' });
      }
    }

    const bridgeGroupId = prepared.some((p) => p.results.some((r) => r.code.startsWith('bridge_'))) ? randomUUID() : null;
    await this.prisma.$transaction(async (tx) => {
      for (const p of prepared) {
        const entryIds = await ChartService.insertEntries(tx, {
          patientId, encounterId: p.proc.encounterId, procedureId: p.proc.id, bridgeGroupId,
          entries: p.results.map((r) => ({ ...r, notes: `${p.proc.code} ${p.proc.name}`, recordedAt: now })),
        });
        const treated = [...new Set(p.results.flatMap((r) => findingsTreatedBy(r, present)))];
        await ChartService.resolveEntries(tx, patientId, treated, `Treated by ${p.proc.code} ${p.proc.name}`);
        for (const m of p.materials) {
          await tx.$executeRawUnsafe(
            `INSERT INTO plugin_dental.material_usages
               (id, tenant_id, procedure_id, patient_id, kind, manufacturer, product, lot_number, serial_number, expiry_date, tooth, notes, created_by, created_at)
             VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9::date, $10, $11, $12::uuid, NOW())`,
            tenantId(), p.proc.id, patientId, m.kind, m.manufacturer, m.product, m.lotNumber, m.serialNumber, m.expiryDate, m.tooth, m.notes, userId(),
          );
        }
        for (const c of p.canals) {
          await tx.$executeRawUnsafe(
            `INSERT INTO plugin_dental.endo_canals
               (id, tenant_id, procedure_id, tooth, canal, working_length_mm, reference_point, master_apical_file, taper, obturation, notes, created_at)
             VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10, NOW())`,
            tenantId(), p.proc.id, c.tooth, c.canal, c.workingLengthMm, c.referencePoint, c.masterApicalFile, c.taper, c.obturation, c.notes,
          );
        }
        const updated = await tx.$executeRawUnsafe(
          `UPDATE plugin_dental.procedures
              SET status = 'completed', completed_at = $3, completed_by = $4::uuid, completion_notes = $5, performed_by = $6::uuid,
                  chart_entry_ids = $7::uuid[], order_synced = $8, updated_by = $4::uuid, updated_at = NOW()
            WHERE id = $1::uuid AND tenant_id = $2::uuid AND status = 'ordered'`,
          p.proc.id, tenantId(), now, userId(), p.notes, performedBy, entryIds, p.proc.clinicalOrderId !== null,
        );
        if (updated !== 1) throw new ConflictException(`${p.proc.code} was completed or cancelled by someone else`);
      }
      await syncPlanItems(tx, tenantId(), prepared.map((p) => p.proc.id), userId());
    });
    return Promise.all(prepared.map((p) => this.get(p.proc.id)));
  }

  /** Cancels an ordered procedure and its core order. */
  async cancel(id: string, reasonRaw: unknown, caller: CallerHeaders): Promise<DentalProcedure> {
    const proc = await this.row(id);
    if (proc.status !== 'ordered') throw new BadRequestException(`Only an ordered procedure can be cancelled; this one is ${proc.status}`);
    const reason = reasonRaw ? String(reasonRaw).trim().slice(0, 1000) : '';
    if (!reason) throw new BadRequestException('A reason is required');
    if (proc.clinicalOrderId) {
      const status = await this.core.clinicalOrderStatus(tenantId(), proc.clinicalOrderId);
      if (status === 'completed') throw new BadRequestException('The core order is already completed; complete the procedure instead');
      if (status && status !== 'cancelled') await this.api.request(caller, 'POST', `/clinical-orders/${proc.clinicalOrderId}/cancel`);
    }
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.$executeRawUnsafe(
        `UPDATE plugin_dental.procedures
            SET status = 'cancelled', completion_notes = $3, order_synced = TRUE, updated_by = $4::uuid, updated_at = NOW()
          WHERE id = $1::uuid AND tenant_id = $2::uuid AND status = 'ordered'`,
        id, tenantId(), `Cancelled: ${reason}`, userId(),
      );
      if (updated !== 1) throw new ConflictException('The procedure changed meanwhile; reload and try again');
      await syncPlanItems(tx, tenantId(), [id], userId());
    });
    return this.row(id);
  }
}
