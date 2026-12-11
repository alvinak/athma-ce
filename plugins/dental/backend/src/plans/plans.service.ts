import { randomUUID } from 'crypto';
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@zeal/database-clinical';
import { CoreApiClient, type CallerHeaders } from '../common/core-api.client';
import { CoreQueries } from '../common/core-queries';
import { DentalSettings } from '../common/dental-settings';
import { requireUuid, rule, tenantId, userId } from '../common/request';
import { toCamel } from '../common/sql';
import { ProceduresService } from '../clinical/procedures.service';
import type { ToothScope } from '../rules/catalog';
import { validateProcedureSite } from '../rules/procedures';
import {
  applyDecisions, assertPlanAction, estimateTotals, itemAmounts, needsApproval, toMinor,
  validateItemFields, validatePhases, type ItemStatus, type PlanAction, type PlanStatus, type PricedItem,
} from '../rules/treatment-plan';
import { refreshPlanStatus } from './plan-progress';

type Tx = Pick<PrismaService, '$queryRawUnsafe' | '$executeRawUnsafe'>;

export interface PlanRow {
  id: string; patientId: string; planGroupId: string; version: number; supersedesId: string | null; encounterId: string | null;
  title: string; notes: string | null; status: PlanStatus; phases: Array<{ phase: number; name: string }>; currency: string;
  estimateStale: boolean; totalMinMinor: number; totalMaxMinor: number; acceptedMinor: number; estimatedAt: string | null;
  approvalRequired: boolean; submittedAt: string | null; submittedBy: string | null; approvedAt: string | null; approvedBy: string | null;
  presentedAt: string | null; presentedBy: string | null; decidedAt: string | null; statusReason: string | null;
  createdBy: string | null; createdAt: string; updatedAt: string;
}

export interface PlanItemRow {
  id: string; planId: string; catalogId: string; diagnosisId: string | null; procedureId: string | null;
  code: string; name: string; toothScope: ToothScope; teeth: number[]; surfaces: string; quadrant: number | null; arch: string | null;
  phase: number; sequence: number; urgency: string; alternativeGroup: string | null; status: ItemStatus; notes: string | null;
  unitPriceMinor: number | null; priceSource: string | null; discountMinor: number; decidedAt: string | null;
}

interface CatalogEntry {
  id: string; code: string; name: string; toothScope: ToothScope; requiresSurfaces: boolean; resultingCondition: string | null;
  billingCode: string | null; listPriceMinor: number | null; currency: string | null; active: boolean;
}

const PLAN_COLUMNS = `id, patient_id, plan_group_id, version, supersedes_id, encounter_id, title, notes, status, phases, currency,
  estimate_stale, total_min_minor, total_max_minor, accepted_minor, estimated_at, approval_required, submitted_at, submitted_by,
  approved_at, approved_by, presented_at, presented_by, decided_at, status_reason, created_by, created_at, updated_at`;
const ITEM_COLUMNS = `id, plan_id, catalog_id, diagnosis_id, procedure_id, code, name, tooth_scope, teeth, surfaces, quadrant, arch,
  phase, sequence, urgency, alternative_group, status, notes, unit_price_minor, price_source, discount_minor, decided_at`;

/**
 * Treatment plans: draft → (specialist approval above the configured
 * threshold) → approved → presented → patient decisions per item → treatment
 * ordered from accepted items → completed. Revising makes a new version and
 * supersedes the old one; every change is written to the plan's event trail.
 */
@Injectable()
export class PlansService {
  private readonly logger = new Logger('DentalPlans');

  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreQueries,
    private readonly api: CoreApiClient,
    private readonly settings: DentalSettings,
    private readonly procedures: ProceduresService,
  ) {}

  // ─── Reads ─────────────────────────────────────────────────────────────────

  async list(patientId: string, q: { status?: string; includeSuperseded?: string }): Promise<Array<PlanRow & { itemCount: number }>> {
    await this.core.getPatient(tenantId(), patientId);
    const params: unknown[] = [tenantId(), patientId];
    const where = ['p.tenant_id = $1::uuid', 'p.patient_id = $2::uuid'];
    if (q.status) { params.push(q.status); where.push(`p.status = $${params.length}`); }
    else if (q.includeSuperseded !== 'true') where.push(`p.status NOT IN ('superseded')`);
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${PLAN_COLUMNS.split(',').map((c) => `p.${c.trim()}`).join(', ')},
              (SELECT COUNT(*)::int FROM plugin_dental.treatment_plan_items i WHERE i.plan_id = p.id) AS item_count
         FROM plugin_dental.treatment_plans p WHERE ${where.join(' AND ')}
        ORDER BY p.created_at DESC LIMIT 200`,
      ...params,
    );
    return rows.map((r) => toCamel(r));
  }

  /** Plans waiting for specialist approval, across patients (for approvers). */
  async pendingApproval(): Promise<Array<PlanRow & { patientName: string; mrn: string }>> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${PLAN_COLUMNS.split(',').map((c) => `p.${c.trim()}`).join(', ')},
              COALESCE(NULLIF(pt.display_name, ''), CONCAT(pt.first_name, ' ', pt.last_name)) AS patient_name, pt.mrn
         FROM plugin_dental.treatment_plans p
         JOIN public.patients pt ON pt.id = p.patient_id AND pt.tenant_id = p.tenant_id
        WHERE p.tenant_id = $1::uuid AND p.status = 'pending_approval'
        ORDER BY p.submitted_at ASC LIMIT 200`,
      tenantId(),
    );
    return rows.map((r) => toCamel(r));
  }

  async get(id: string) {
    const plan = await this.plan(this.prisma, id);
    const items = await this.items(this.prisma, id);
    const [events, versions] = await Promise.all([
      this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
        `SELECT id, item_id, event, from_status, to_status, reason, data, actor_id, created_at
           FROM plugin_dental.treatment_plan_events WHERE plan_id = $1::uuid AND tenant_id = $2::uuid ORDER BY created_at, id`,
        id, tenantId(),
      ),
      this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
        `SELECT id, version, status, created_at FROM plugin_dental.treatment_plans
          WHERE plan_group_id = $1::uuid AND tenant_id = $2::uuid ORDER BY version`,
        plan.planGroupId, tenantId(),
      ),
    ]);
    return {
      ...plan,
      items: items.map((i) => ({ ...i, ...itemAmounts(i) })),
      totals: estimateTotals(items as PricedItem[]),
      events: events.map((e) => toCamel(e)),
      versions: versions.map((v) => toCamel(v)),
    };
  }

  // ─── Draft editing ─────────────────────────────────────────────────────────

  async create(patientId: string, body: Record<string, unknown>) {
    await this.core.getPatient(tenantId(), patientId);
    const title = String(body?.title ?? '').trim() || 'Treatment plan';
    if (title.length > 200) throw new BadRequestException('title is at most 200 characters');
    const phases = body?.phases === undefined ? [{ phase: 1, name: 'Treatment' }] : rule(() => validatePhases(body.phases));
    let encounterId: string | null = null;
    if (body?.encounterId) {
      encounterId = requireUuid(body.encounterId, 'encounterId');
      await this.core.getEncounterOfPatient(tenantId(), patientId, encounterId);
    }
    const id = randomUUID();
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        `INSERT INTO plugin_dental.treatment_plans
           (id, tenant_id, patient_id, plan_group_id, version, encounter_id, title, notes, status, phases, created_by, updated_by, created_at, updated_at)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $1::uuid, 1, $4::uuid, $5, $6, 'draft', $7::jsonb, $8::uuid, $8::uuid, NOW(), NOW())`,
        id, tenantId(), patientId, encounterId, title, this.text(body?.notes, 4000, 'notes'), JSON.stringify(phases), userId(),
      );
      await this.event(tx, id, 'created', null, 'draft');
    });
    return this.get(id);
  }

  async update(id: string, body: Record<string, unknown>) {
    return this.withPlan(id, 'edit', async (tx, plan) => {
      const title = body?.title === undefined ? plan.title : String(body.title).trim();
      if (!title || title.length > 200) throw new BadRequestException('title must be 1–200 characters');
      const notes = body?.notes === undefined ? plan.notes : this.text(body.notes, 4000, 'notes');
      let phases = plan.phases;
      if (body?.phases !== undefined) {
        phases = rule(() => validatePhases(body.phases));
        const [used] = await tx.$queryRawUnsafe<Array<{ max: number | null }>>(
          'SELECT MAX(phase)::int AS max FROM plugin_dental.treatment_plan_items WHERE plan_id = $1::uuid', id,
        );
        if ((used?.max ?? 0) > phases.length) throw new BadRequestException(`Items still use phase ${used!.max}; move them first`);
      }
      await tx.$executeRawUnsafe(
        `UPDATE plugin_dental.treatment_plans SET title = $3, notes = $4, phases = $5::jsonb, updated_by = $6::uuid, updated_at = NOW()
          WHERE id = $1::uuid AND tenant_id = $2::uuid`,
        id, tenantId(), title, notes, JSON.stringify(phases), userId(),
      );
    });
  }

  async addItem(planId: string, body: Record<string, unknown>) {
    return this.withPlan(planId, 'edit', async (tx, plan) => {
      const entry = await this.catalogEntry(tx, { id: body?.catalogId, code: body?.code });
      if (!entry.active) throw new BadRequestException(`${entry.code} is inactive in the catalogue`);
      const site = rule(() => validateProcedureSite(entry, body));
      const fields = rule(() => validateItemFields(body, plan.phases.map((p) => p.phase)));
      const diagnosisId = await this.diagnosisOf(tx, plan.patientId, body?.diagnosisId);
      const manual = this.manualPrice(body);
      const [seq] = await tx.$queryRawUnsafe<Array<{ next: number }>>(
        'SELECT COALESCE(MAX(sequence), 0)::int + 1 AS next FROM plugin_dental.treatment_plan_items WHERE plan_id = $1::uuid', planId,
      );
      const itemId = randomUUID();
      await tx.$executeRawUnsafe(
        `INSERT INTO plugin_dental.treatment_plan_items
           (id, tenant_id, plan_id, catalog_id, diagnosis_id, code, name, tooth_scope, teeth, surfaces, quadrant, arch, phase, sequence,
            urgency, alternative_group, status, notes, unit_price_minor, price_source, discount_minor, created_by, updated_by, created_at, updated_at)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6, $7, $8, $9::smallint[], $10, $11, $12, $13, $14,
                 $15, $16, 'proposed', $17, $18, $19, $20, $21::uuid, $21::uuid, NOW(), NOW())`,
        itemId, tenantId(), planId, entry.id, diagnosisId, entry.code, entry.name, entry.toothScope, site.teeth, site.surfaces,
        site.quadrant, site.arch, fields.phase, seq?.next ?? 1, fields.urgency, fields.alternativeGroup, fields.notes,
        manual ?? null, manual === null ? null : 'manual', fields.discountMinor, userId(),
      );
      await this.event(tx, planId, 'item_added', null, null, null, { code: entry.code, teeth: site.teeth }, itemId);
      await this.markStale(tx, planId);
    });
  }

  async updateItem(itemId: string, body: Record<string, unknown>) {
    const item = await this.item(this.prisma, itemId);
    return this.withPlan(item.planId, 'edit', async (tx, plan) => {
      const entry = await this.catalogEntry(tx, { id: item.catalogId });
      const siteInput = {
        teeth: body?.teeth ?? item.teeth, surfaces: body?.surfaces ?? item.surfaces,
        quadrant: body?.quadrant !== undefined ? body.quadrant : item.quadrant, arch: body?.arch !== undefined ? body.arch : item.arch,
      };
      const site = rule(() => validateProcedureSite(entry, siteInput));
      const fields = rule(() => validateItemFields({
        phase: body?.phase ?? item.phase, urgency: body?.urgency ?? item.urgency,
        alternativeGroup: body?.alternativeGroup !== undefined ? body.alternativeGroup : item.alternativeGroup,
        discountMinor: body?.discountMinor ?? item.discountMinor, notes: body?.notes !== undefined ? body.notes : item.notes,
      }, plan.phases.map((p) => p.phase)));
      const diagnosisId = body?.diagnosisId !== undefined ? await this.diagnosisOf(tx, plan.patientId, body.diagnosisId) : item.diagnosisId;
      let price = item.unitPriceMinor;
      let source = item.priceSource;
      if (body?.unitPriceMinor !== undefined) {
        const manual = this.manualPrice(body);
        price = manual;
        source = manual === null ? null : 'manual';
      }
      await tx.$executeRawUnsafe(
        `UPDATE plugin_dental.treatment_plan_items
            SET teeth = $3::smallint[], surfaces = $4, quadrant = $5, arch = $6, phase = $7, urgency = $8, alternative_group = $9,
                discount_minor = $10, notes = $11, diagnosis_id = $12::uuid, unit_price_minor = $13, price_source = $14,
                updated_by = $15::uuid, updated_at = NOW()
          WHERE id = $1::uuid AND tenant_id = $2::uuid`,
        itemId, tenantId(), site.teeth, site.surfaces, site.quadrant, site.arch, fields.phase, fields.urgency, fields.alternativeGroup,
        fields.discountMinor, fields.notes, diagnosisId, price, source, userId(),
      );
      await this.event(tx, plan.id, 'item_changed', null, null, null, null, itemId);
      await this.markStale(tx, plan.id);
    });
  }

  async removeItem(itemId: string) {
    const item = await this.item(this.prisma, itemId);
    return this.withPlan(item.planId, 'edit', async (tx, plan) => {
      await tx.$executeRawUnsafe('DELETE FROM plugin_dental.treatment_plan_items WHERE id = $1::uuid AND tenant_id = $2::uuid', itemId, tenantId());
      await this.event(tx, plan.id, 'item_removed', null, null, null, { code: item.code, teeth: item.teeth });
      await this.markStale(tx, plan.id);
    });
  }

  // ─── Estimate ──────────────────────────────────────────────────────────────

  /**
   * Prices every item that has no manual price: the RCM fee schedule price for
   * the catalogue's billing code (code type INTERNAL), otherwise the catalogue
   * list price. Returns the plan with `warnings` for items left unpriced.
   */
  async estimate(id: string, caller: CallerHeaders) {
    const plan = await this.plan(this.prisma, id);
    rule(() => assertPlanAction(plan.status, 'edit'));
    const items = await this.items(this.prisma, id);
    const warnings: string[] = [];
    const prices = new Map<string, { price: number | null; source: string | null; currency: string | null }>();
    for (const item of items) {
      if (item.priceSource === 'manual') continue;
      const entry = await this.catalogEntry(this.prisma, { id: item.catalogId });
      let price: number | null = null;
      let source: string | null = null;
      let currency: string | null = entry.currency;
      if (entry.billingCode) {
        try {
          const found = await this.api.rcm<{ effectiveAmount?: number | string; currency?: string }>(
            caller, 'POST', '/fee-schedules/lookup-price', { code: entry.billingCode, codeType: 'INTERNAL' },
          );
          if (found && found.effectiveAmount !== undefined && found.effectiveAmount !== null) {
            price = toMinor(found.effectiveAmount);
            source = 'fee_schedule';
            currency = found.currency ?? currency;
          }
        } catch (err) {
          warnings.push(`Fee schedule lookup failed for ${entry.code} (${(err as Error).message}); used the list price`);
        }
      }
      if (price === null && entry.listPriceMinor !== null) { price = entry.listPriceMinor; source = 'list_price'; }
      if (price === null) warnings.push(`${entry.code} ${entry.name} has no price; enter one by hand`);
      prices.set(item.id, { price, source, currency });
    }
    const currencies = new Set([...prices.values()].filter((p) => p.price !== null && p.currency).map((p) => p.currency!));
    if (currencies.size > 1) throw new BadRequestException(`Items are priced in more than one currency (${[...currencies].join(', ')})`);
    const currency = [...currencies][0] ?? plan.currency;

    await this.withPlan(id, 'edit', async (tx) => {
      for (const [itemId, p] of prices) {
        await tx.$executeRawUnsafe(
          `UPDATE plugin_dental.treatment_plan_items SET unit_price_minor = $3, price_source = $4, updated_at = NOW()
            WHERE id = $1::uuid AND tenant_id = $2::uuid AND (price_source IS DISTINCT FROM 'manual')`,
          itemId, tenantId(), p.price, p.source ?? 'none',
        );
      }
      await tx.$executeRawUnsafe(
        `UPDATE plugin_dental.treatment_plans SET currency = $3, estimate_stale = FALSE, estimated_at = NOW(), updated_by = $4::uuid, updated_at = NOW()
          WHERE id = $1::uuid AND tenant_id = $2::uuid`,
        id, tenantId(), currency, userId(),
      );
      await this.event(tx, id, 'estimated', null, null, null, { warnings });
    });
    return { ...(await this.get(id)), warnings };
  }

  // ─── Status flow ───────────────────────────────────────────────────────────

  async submit(id: string, facilityId: string | null) {
    const threshold = await this.settings.approvalThresholdMinor(tenantId(), facilityId);
    return this.withPlan(id, 'submit', async (tx, plan) => {
      const items = await this.items(tx, id);
      if (items.length === 0) throw new BadRequestException('Add at least one item before submitting');
      if (plan.estimateStale) throw new BadRequestException('The estimate is out of date; run the estimate first');
      const unpriced = items.filter((i) => i.unitPriceMinor === null);
      if (unpriced.length) throw new BadRequestException(`${unpriced.length} item(s) have no price: ${unpriced.map((i) => i.code).join(', ')}`);
      const totals = estimateTotals(items as PricedItem[]);
      const approval = needsApproval(totals.totalMaxMinor, threshold);
      const next: PlanStatus = approval ? 'pending_approval' : 'approved';
      await tx.$executeRawUnsafe(
        `UPDATE plugin_dental.treatment_plans
            SET status = $3, approval_required = $4, submitted_at = NOW(), submitted_by = $5::uuid,
                approved_at = CASE WHEN $4 THEN NULL ELSE NOW() END, status_reason = NULL, updated_by = $5::uuid, updated_at = NOW()
          WHERE id = $1::uuid AND tenant_id = $2::uuid`,
        id, tenantId(), next, approval, userId(),
      );
      await this.event(tx, id, 'submitted', plan.status, next, null, { totalMaxMinor: totals.totalMaxMinor, thresholdMinor: threshold });
    });
  }

  async approve(id: string) {
    return this.withPlan(id, 'approve', async (tx, plan) => {
      await this.setStatus(tx, id, 'approved', `approved_at = NOW(), approved_by = $4::uuid`);
      await this.event(tx, id, 'approved', plan.status, 'approved');
    });
  }

  async reject(id: string, reasonRaw: unknown) {
    const reason = this.reason(reasonRaw);
    return this.withPlan(id, 'reject', async (tx, plan) => {
      await this.setStatus(tx, id, 'draft', `status_reason = $5`, reason);
      await this.event(tx, id, 'rejected', plan.status, 'draft', reason);
    });
  }

  async present(id: string) {
    return this.withPlan(id, 'present', async (tx, plan) => {
      await this.setStatus(tx, id, 'presented', `presented_at = NOW(), presented_by = $4::uuid`);
      await this.event(tx, id, 'presented', plan.status, 'presented');
    });
  }

  async decide(id: string, body: Record<string, unknown>) {
    const decisions = Array.isArray(body?.decisions) ? (body.decisions as Array<Record<string, unknown>>) : null;
    if (!decisions) throw new BadRequestException('decisions must be a list of { itemId, decision }');
    return this.withPlan(id, 'decide', async (tx, plan) => {
      const items = await this.items(tx, id);
      const result = rule(() => applyDecisions(items, decisions.map((d) => ({ itemId: String(d?.itemId ?? ''), decision: String(d?.decision ?? '') }))));
      for (const [itemId, decision] of result.statuses) {
        const before = items.find((i) => i.id === itemId)!.status;
        if (before === decision) continue;
        await tx.$executeRawUnsafe(
          `UPDATE plugin_dental.treatment_plan_items SET status = $3, decided_at = NOW(), updated_by = $4::uuid, updated_at = NOW()
            WHERE id = $1::uuid AND tenant_id = $2::uuid`,
          itemId, tenantId(), decision, userId(),
        );
        await this.event(tx, id, `item_${decision}`, before, decision, null, null, itemId);
      }
      await this.setStatus(tx, id, result.planStatus, 'decided_at = NOW()');
      if (plan.status !== result.planStatus) await this.event(tx, id, 'decided', plan.status, result.planStatus);
    });
  }

  /** Orders an accepted item as a procedure in an encounter (core clinical order + dental procedure). */
  async orderItem(itemId: string, body: Record<string, unknown>, caller: CallerHeaders) {
    const item = await this.item(this.prisma, itemId);
    const plan = await this.plan(this.prisma, item.planId);
    rule(() => assertPlanAction(plan.status, 'order'));
    if (item.status !== 'accepted') throw new BadRequestException(`Only an accepted item can be ordered; this one is ${item.status}`);
    const procedure = await this.procedures.create(plan.patientId, {
      encounterId: body?.encounterId, catalogId: item.catalogId, teeth: item.teeth, surfaces: item.surfaces,
      quadrant: item.quadrant, arch: item.arch, diagnosisId: item.diagnosisId, notes: body?.notes ?? item.notes, staffId: body?.staffId,
    }, caller, { planItemId: item.id });
    try {
      await this.prisma.$transaction(async (tx) => {
        const updated = await tx.$executeRawUnsafe(
          `UPDATE plugin_dental.treatment_plan_items SET status = 'ordered', procedure_id = $3::uuid, updated_by = $4::uuid, updated_at = NOW()
            WHERE id = $1::uuid AND tenant_id = $2::uuid AND status = 'accepted'`,
          itemId, tenantId(), procedure.id, userId(),
        );
        if (updated !== 1) throw new ConflictException('The item was ordered or changed by someone else');
        await this.event(tx, plan.id, 'item_ordered', 'accepted', 'ordered', null, { procedureId: procedure.id, encounterId: procedure.encounterId }, itemId);
        await refreshPlanStatus(tx, tenantId(), plan.id, userId());
      });
    } catch (err) {
      await this.procedures.cancel(procedure.id, 'Ordering from the treatment plan failed', caller).catch((e) =>
        this.logger.error(`Could not cancel procedure ${procedure.id} after a failed plan link: ${(e as Error).message}`));
      throw err;
    }
    return { plan: await this.get(plan.id), procedure };
  }

  /** New draft version with the open items (proposed again); the old version is superseded. */
  async revise(id: string, reasonRaw: unknown) {
    const reason = reasonRaw ? this.text(reasonRaw, 1000, 'reason') : null;
    let newId = '';
    await this.withPlan(id, 'revise', async (tx, plan) => {
      const items = await this.items(tx, id);
      if (items.some((i) => i.status === 'ordered')) {
        throw new BadRequestException('Complete or cancel the procedures ordered from this plan before revising it');
      }
      const [max] = await tx.$queryRawUnsafe<Array<{ v: number }>>(
        'SELECT MAX(version)::int AS v FROM plugin_dental.treatment_plans WHERE plan_group_id = $1::uuid AND tenant_id = $2::uuid',
        plan.planGroupId, tenantId(),
      );
      newId = randomUUID();
      await tx.$executeRawUnsafe(
        `INSERT INTO plugin_dental.treatment_plans
           (id, tenant_id, patient_id, plan_group_id, version, supersedes_id, encounter_id, title, notes, status, phases, currency,
            estimate_stale, created_by, updated_by, created_at, updated_at)
         SELECT $3::uuid, tenant_id, patient_id, plan_group_id, $4, id, encounter_id, title, notes, 'draft', phases, currency,
                TRUE, $5::uuid, $5::uuid, NOW(), NOW()
           FROM plugin_dental.treatment_plans WHERE id = $1::uuid AND tenant_id = $2::uuid`,
        id, tenantId(), newId, (max?.v ?? plan.version) + 1, userId(),
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO plugin_dental.treatment_plan_items
           (id, tenant_id, plan_id, catalog_id, diagnosis_id, procedure_id, code, name, tooth_scope, teeth, surfaces, quadrant, arch, phase,
            sequence, urgency, alternative_group, status, notes, unit_price_minor, price_source, discount_minor, created_by, updated_by, created_at, updated_at)
         SELECT gen_random_uuid(), tenant_id, $3::uuid, catalog_id, diagnosis_id,
                CASE WHEN status = 'completed' THEN procedure_id END, code, name, tooth_scope, teeth, surfaces, quadrant, arch, phase,
                sequence, urgency, alternative_group, CASE WHEN status = 'completed' THEN 'completed' ELSE 'proposed' END, notes,
                unit_price_minor, price_source, discount_minor, $4::uuid, $4::uuid, NOW(), NOW()
           FROM plugin_dental.treatment_plan_items
          WHERE plan_id = $1::uuid AND tenant_id = $2::uuid AND status <> 'cancelled'`,
        id, tenantId(), newId, userId(),
      );
      await this.setStatus(tx, id, 'superseded', 'status_reason = $5', reason);
      await this.event(tx, id, 'superseded', plan.status, 'superseded', reason, { newPlanId: newId });
      await this.event(tx, newId, 'created', null, 'draft', reason, { revisionOf: id, fromVersion: plan.version });
      await this.storeTotals(tx, newId);
    });
    return this.get(newId);
  }

  async cancel(id: string, reasonRaw: unknown) {
    const reason = this.reason(reasonRaw);
    return this.withPlan(id, 'cancel', async (tx, plan) => {
      const items = await this.items(tx, id);
      if (items.some((i) => i.status === 'ordered')) throw new BadRequestException('Procedures ordered from this plan are still open');
      await this.setStatus(tx, id, 'cancelled', 'status_reason = $5', reason);
      await this.event(tx, id, 'cancelled', plan.status, 'cancelled', reason);
    });
  }

  // ─── Helpers ───────────────────────────────────────────────────────────────

  /** Locks the plan, checks the action is allowed, runs the change, refreshes totals and returns the plan. */
  private async withPlan(id: string, action: PlanAction, fn: (tx: Tx, plan: PlanRow) => Promise<void>) {
    await this.prisma.$transaction(async (tx) => {
      const plan = await this.plan(tx, id, true);
      rule(() => assertPlanAction(plan.status, action));
      await fn(tx, plan);
      await this.storeTotals(tx, id);
    });
    return this.get(id);
  }

  private async plan(db: Tx, id: string, lock = false): Promise<PlanRow> {
    const rows = await db.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${PLAN_COLUMNS} FROM plugin_dental.treatment_plans WHERE id = $1::uuid AND tenant_id = $2::uuid${lock ? ' FOR UPDATE' : ''}`,
      id, tenantId(),
    );
    if (!rows[0]) throw new NotFoundException('Treatment plan not found');
    return toCamel<PlanRow>(rows[0]);
  }

  private async items(db: Tx, planId: string): Promise<PlanItemRow[]> {
    const rows = await db.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${ITEM_COLUMNS} FROM plugin_dental.treatment_plan_items WHERE plan_id = $1::uuid AND tenant_id = $2::uuid
        ORDER BY phase, sequence`,
      planId, tenantId(),
    );
    return rows.map((r) => toCamel<PlanItemRow>(r));
  }

  private async item(db: Tx, id: string): Promise<PlanItemRow> {
    const rows = await db.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${ITEM_COLUMNS} FROM plugin_dental.treatment_plan_items WHERE id = $1::uuid AND tenant_id = $2::uuid`, id, tenantId(),
    );
    if (!rows[0]) throw new NotFoundException('Plan item not found');
    return toCamel<PlanItemRow>(rows[0]);
  }

  private async catalogEntry(db: Tx, by: { id?: unknown; code?: unknown }): Promise<CatalogEntry> {
    const byId = by.id !== undefined && by.id !== null && by.id !== '';
    const rows = await db.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT id, code, name, tooth_scope, requires_surfaces, resulting_condition, billing_code, list_price_minor, currency, active
         FROM plugin_dental.procedure_catalog WHERE tenant_id = $1::uuid AND ${byId ? 'id = $2::uuid' : 'code = $2'}`,
      tenantId(), byId ? requireUuid(by.id, 'catalogId') : String(by.code ?? '').trim().toUpperCase(),
    );
    if (!rows[0]) throw new BadRequestException('Unknown procedure: give a catalogId or code from the procedure catalogue');
    return toCamel<CatalogEntry>(rows[0]);
  }

  private async diagnosisOf(db: Tx, patientId: string, raw: unknown): Promise<string | null> {
    if (raw === undefined || raw === null || raw === '') return null;
    const id = requireUuid(raw, 'diagnosisId');
    const rows = await db.$queryRawUnsafe<Array<{ patient_id: string; status: string }>>(
      'SELECT patient_id, status FROM plugin_dental.diagnoses WHERE id = $1::uuid AND tenant_id = $2::uuid', id, tenantId(),
    );
    if (!rows[0] || rows[0].patient_id !== patientId || rows[0].status === 'entered_in_error') {
      throw new BadRequestException('diagnosisId is not a diagnosis of this patient');
    }
    return id;
  }

  private manualPrice(body: Record<string, unknown>): number | null {
    if (body?.unitPriceMinor === undefined || body.unitPriceMinor === null || body.unitPriceMinor === '') return null;
    const n = Number(body.unitPriceMinor);
    if (!Number.isInteger(n) || n < 0) throw new BadRequestException('unitPriceMinor must be a whole number ≥ 0 (minor units)');
    return n;
  }

  private async markStale(tx: Tx, planId: string) {
    await tx.$executeRawUnsafe('UPDATE plugin_dental.treatment_plans SET estimate_stale = TRUE WHERE id = $1::uuid', planId);
  }

  private async storeTotals(tx: Tx, planId: string) {
    const totals = estimateTotals((await this.items(tx, planId)) as PricedItem[]);
    await tx.$executeRawUnsafe(
      `UPDATE plugin_dental.treatment_plans SET total_min_minor = $3, total_max_minor = $4, accepted_minor = $5
        WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      planId, tenantId(), totals.totalMinMinor, totals.totalMaxMinor, totals.acceptedMinor,
    );
  }

  /** Sets the plan status; `extra` is more SET SQL using $4 (user) and $5 (value). */
  private async setStatus(tx: Tx, id: string, status: PlanStatus, extra: string, value: unknown = null) {
    const params: unknown[] = [id, tenantId(), status, userId()];
    if (extra.includes('$5')) params.push(value);
    await tx.$executeRawUnsafe(
      `UPDATE plugin_dental.treatment_plans SET status = $3, ${extra}, updated_by = $4::uuid, updated_at = NOW()
        WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      ...params,
    );
  }

  private async event(
    tx: Tx, planId: string, event: string, from: string | null, to: string | null,
    reason: string | null = null, data: unknown = null, itemId: string | null = null,
  ) {
    await tx.$executeRawUnsafe(
      `INSERT INTO plugin_dental.treatment_plan_events (id, tenant_id, plan_id, item_id, event, from_status, to_status, reason, data, actor_id, created_at)
       VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8::jsonb, $9::uuid, clock_timestamp())`,
      tenantId(), planId, itemId, event, from, to, reason, data === null ? null : JSON.stringify(data), userId(),
    );
  }

  private text(raw: unknown, max: number, field: string): string | null {
    const s = raw === undefined || raw === null ? '' : String(raw).trim();
    if (s.length > max) throw new BadRequestException(`${field} is at most ${max} characters`);
    return s || null;
  }

  private reason(raw: unknown): string {
    const r = this.text(raw, 1000, 'reason');
    if (!r) throw new BadRequestException('A reason is required');
    return r;
  }
}

