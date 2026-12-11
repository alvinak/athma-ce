import { BadRequestException, ConflictException, HttpException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@zeal/database-clinical';
import { CoreApiClient, type CallerHeaders } from '../common/core-api.client';
import { CoreQueries } from '../common/core-queries';
import { rule, tenantId, userId } from '../common/request';
import { toCamel } from '../common/sql';
import { assertCanPost, chargeNote, majorToMinor, procedureCharge, rcmAmounts, type ChargeLine } from '../rules/billing';
import { itemAmounts } from '../rules/treatment-plan';

/** The RCM billing item used for lab fees (seed/plugins/dental/30-rcm-billing.sql). */
export const LAB_FEE_BILLING_CODE = 'D-LABFEE';

/** A post that has been "posting" this long without finishing may be retried. */
const STALE_POSTING = "INTERVAL '60 seconds'";

interface RcmCharge {
  id: string; sourceId?: string | null; sourceType?: string | null; status: string; grossAmount: unknown;
  chargeDate?: string; notes?: string | null; billingItem?: { billingCode?: string; billingDescription?: string } | null;
}

export interface ChargeResult {
  id: string;
  chargeStatus: string;
  chargeId: string | null;
  chargeError: string | null;
  chargeAmountMinor: number | null;
}

/**
 * Posts dental charges to RCM: one charge per completed procedure (source
 * `order`, the core clinical order id) and one per lab fee (source `manual`,
 * the lab case id). RCM has no idempotency key, so before creating a charge the
 * plugin looks for a live charge with the same source id and adopts it; a post
 * cut off half-way is therefore safe to retry.
 *
 * RCM endpoints do not check permissions (see DENTAL-PLUGIN.md); the plugin's
 * own `dental.billing.post` check is the gate.
 */
@Injectable()
export class BillingService {
  private readonly logger = new Logger('DentalBilling');

  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreQueries,
    private readonly api: CoreApiClient,
  ) {}

  // ─── RCM lookups ──────────────────────────────────────────────────────────

  private async billingItemId(caller: CallerHeaders, code: string): Promise<string> {
    const res = await this.api.rcm<unknown>(caller, 'GET', `/billing-items?billingCodeType=INTERNAL&search=${encodeURIComponent(code)}`);
    const list = (Array.isArray(res) ? res : ((res as { data?: unknown[]; items?: unknown[] })?.data ?? (res as { items?: unknown[] })?.items ?? [])) as
      Array<{ id: string; billingCode: string; billingCodeType: string; isActive?: boolean }>;
    const item = list.find((i) => i.billingCode === code && i.billingCodeType === 'INTERNAL' && i.isActive !== false);
    if (!item) throw new BadRequestException(`RCM has no active INTERNAL billing item ${code} (seed 30-rcm-billing.sql creates them)`);
    return item.id;
  }

  private async liveChargeFor(caller: CallerHeaders, patientId: string, sourceId: string): Promise<RcmCharge | null> {
    const res = await this.api.rcm<RcmCharge[]>(caller, 'GET', `/charges/patient/${patientId}`);
    return (Array.isArray(res) ? res : []).find((c) => c.sourceId === sourceId && c.status !== 'cancelled') ?? null;
  }

  private async schedulePrice(caller: CallerHeaders, code: string): Promise<number | null> {
    try {
      const found = await this.api.rcm<{ effectiveAmount?: unknown }>(caller, 'POST', '/fee-schedules/lookup-price', { code, codeType: 'INTERNAL' });
      return majorToMinor(found?.effectiveAmount);
    } catch (err) {
      this.logger.warn(`Fee schedule lookup for ${code} failed: ${(err as Error).message}`);
      return null;
    }
  }

  // ─── Claiming a record for posting ──────────────────────────────────────────

  /**
   * Marks the row `posting` if it may be posted now. A row already `posting`
   * for less than a minute is someone else's post in progress (409).
   */
  private async claim(table: 'procedures' | 'lab_cases', id: string, statusOk: string, what: 'procedure' | 'lab case'): Promise<void> {
    const claimed = await this.prisma.$executeRawUnsafe(
      `UPDATE plugin_dental.${table}
          SET charge_status = 'posting', charge_error = NULL, updated_at = NOW()
        WHERE id = $1::uuid AND tenant_id = $2::uuid AND ${statusOk}
          AND (charge_status IN ('not_posted', 'failed') OR (charge_status = 'posting' AND updated_at < NOW() - ${STALE_POSTING}))`,
      id, tenantId(),
    );
    if (claimed === 1) return;
    const rows = await this.prisma.$queryRawUnsafe<Array<{ status: string; charge_status: string }>>(
      `SELECT status, charge_status FROM plugin_dental.${table} WHERE id = $1::uuid AND tenant_id = $2::uuid`, id, tenantId(),
    );
    const r = rows[0];
    if (!r) throw new NotFoundException(`${what === 'procedure' ? 'Procedure' : 'Lab case'} not found`);
    if (r.charge_status === 'posting') throw new ConflictException('A charge for this is being posted right now; try again in a minute');
    rule(() => assertCanPost(r.status, r.charge_status, what));
    if (what === 'lab case') throw new BadRequestException('This lab case has no lab fee to charge');
    throw new ConflictException('The record changed; reload and try again');
  }

  private async finish(table: 'procedures' | 'lab_cases', id: string, result: { chargeId: string; amountMinor: number | null; currency: string }) {
    const extra = table === 'procedures' ? ', charge_amount_minor = $4, charge_currency = $5, charged_at = NOW()' : '';
    const params: unknown[] = [id, tenantId(), result.chargeId];
    if (table === 'procedures') params.push(result.amountMinor, result.currency);
    await this.prisma.$executeRawUnsafe(
      `UPDATE plugin_dental.${table} SET charge_status = 'posted', charge_id = $3::uuid, charge_error = NULL${extra}, updated_at = NOW()
        WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      ...params,
    );
  }

  private async fail(table: 'procedures' | 'lab_cases', id: string, err: unknown): Promise<string> {
    const message = (err instanceof HttpException ? String((err.getResponse() as { message?: unknown })?.message ?? err.message) : (err as Error)?.message) || 'Charge failed';
    await this.prisma.$executeRawUnsafe(
      `UPDATE plugin_dental.${table} SET charge_status = 'failed', charge_error = $3, updated_at = NOW() WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      id, tenantId(), message.slice(0, 1000),
    );
    return message;
  }

  // ─── Procedures ───────────────────────────────────────────────────────────

  /** Posts (or retries) the charge of one completed procedure. Throws when it fails; the row then shows `failed`. */
  async postProcedure(id: string, caller: CallerHeaders): Promise<ChargeResult> {
    await this.claim('procedures', id, "status = 'completed'", 'procedure');
    try {
      const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
        `SELECT p.id, p.patient_id, p.encounter_id, p.clinical_order_id, p.code, p.name, p.teeth, p.surfaces, p.quadrant, p.arch,
                c.billing_code, c.tooth_scope, c.list_price_minor AS price_minor, COALESCE(c.currency, 'INR') AS currency,
                i.unit_price_minor AS plan_unit_price_minor, i.discount_minor AS plan_discount_minor, pl.currency AS plan_currency
           FROM plugin_dental.procedures p
           JOIN plugin_dental.procedure_catalog c ON c.id = p.catalog_id AND c.tenant_id = p.tenant_id
           LEFT JOIN plugin_dental.treatment_plan_items i ON i.id = p.plan_item_id AND i.tenant_id = p.tenant_id
           LEFT JOIN plugin_dental.treatment_plans pl ON pl.id = i.plan_id AND pl.tenant_id = p.tenant_id
          WHERE p.id = $1::uuid AND p.tenant_id = $2::uuid`,
        id, tenantId(),
      );
      const p = toCamel<{
        id: string; patientId: string; encounterId: string; clinicalOrderId: string | null; code: string; name: string;
        teeth: number[]; surfaces: string; quadrant: number | null; arch: string | null; billingCode: string | null;
        toothScope: string; priceMinor: number | null; currency: string; planUnitPriceMinor: number | null;
        planDiscountMinor: number | null; planCurrency: string | null;
      }>(rows[0]!);
      if (!p.billingCode) throw new BadRequestException(`${p.code} has no billing code in the procedure catalogue`);
      const sourceId = p.clinicalOrderId ?? p.id;
      const currency = p.planCurrency ?? p.currency;

      const existing = await this.liveChargeFor(caller, p.patientId, sourceId);
      if (existing) {
        await this.finish('procedures', id, { chargeId: existing.id, amountMinor: majorToMinor(existing.grossAmount), currency });
      } else {
        const billingItemId = await this.billingItemId(caller, p.billingCode);
        const plan = p.planUnitPriceMinor !== null ? { unitPriceMinor: p.planUnitPriceMinor, discountMinor: p.planDiscountMinor ?? 0 } : null;
        const scheduleMinor = plan ? null : await this.schedulePrice(caller, p.billingCode);
        const line: ChargeLine = rule(() => procedureCharge({ toothScope: p.toothScope, teeth: p.teeth, plan, scheduleMinor, listMinor: p.priceMinor }));
        const charge = await this.api.rcm<RcmCharge>(caller, 'POST', '/charges', {
          patientId: p.patientId,
          encounterId: p.encounterId,
          billingItemId,
          ...rcmAmounts(line),
          sourceType: 'order',
          sourceId,
          notes: chargeNote({ ...p, line, currency }),
        });
        await this.finish('procedures', id, { chargeId: charge.id, amountMinor: line.grossMinor, currency });
      }
    } catch (err) {
      const message = await this.fail('procedures', id, err);
      if (err instanceof HttpException) throw err;
      throw new BadRequestException(message);
    }
    return this.procedureResult(id);
  }

  private async procedureResult(id: string): Promise<ChargeResult> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT id, charge_status, charge_id, charge_error, charge_amount_minor FROM plugin_dental.procedures WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      id, tenantId(),
    );
    return toCamel<ChargeResult>(rows[0]!);
  }

  /**
   * Posts the charges of just-completed procedures, one by one. A failure is
   * recorded on that procedure (`failed`, with the message) and does not stop
   * the others or undo the completion; the Finance tab offers a retry.
   */
  async postAfterCompletion(ids: string[], caller: CallerHeaders): Promise<ChargeResult[]> {
    const out: ChargeResult[] = [];
    for (const id of ids) {
      try {
        out.push(await this.postProcedure(id, caller));
      } catch (err) {
        this.logger.warn(`Charge for procedure ${id} not posted: ${(err as Error).message}`);
        out.push(await this.procedureResult(id));
      }
    }
    return out;
  }

  // ─── Lab fees ─────────────────────────────────────────────────────────────

  /** Posts (or retries) the lab fee of a received lab case as a charge. */
  async postLabFee(caseId: string, caller: CallerHeaders): Promise<ChargeResult> {
    await this.claim('lab_cases', caseId, "status IN ('received', 'tried_in', 'fitted') AND lab_fee_minor > 0", 'lab case');
    try {
      const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
        `SELECT l.id, l.case_number, l.patient_id, l.encounter_id, l.work_type, l.teeth, l.lab_fee_minor, l.currency, v.name AS vendor_name
           FROM plugin_dental.lab_cases l JOIN plugin_dental.lab_vendors v ON v.id = l.vendor_id
          WHERE l.id = $1::uuid AND l.tenant_id = $2::uuid`,
        caseId, tenantId(),
      );
      const l = toCamel<{ id: string; caseNumber: string; patientId: string; encounterId: string | null; workType: string; teeth: number[];
        labFeeMinor: number; currency: string; vendorName: string }>(rows[0]!);
      const existing = await this.liveChargeFor(caller, l.patientId, l.id);
      if (existing) {
        await this.finish('lab_cases', caseId, { chargeId: existing.id, amountMinor: null, currency: l.currency });
      } else {
        const billingItemId = await this.billingItemId(caller, LAB_FEE_BILLING_CODE);
        const site = l.teeth.length ? ` · teeth ${l.teeth.join(', ')}` : '';
        const charge = await this.api.rcm<RcmCharge>(caller, 'POST', '/charges', {
          patientId: l.patientId,
          ...(l.encounterId ? { encounterId: l.encounterId } : {}),
          billingItemId,
          quantity: 1,
          unitPrice: l.labFeeMinor / 100,
          grossAmount: l.labFeeMinor / 100,
          sourceType: 'manual',
          sourceId: l.id,
          notes: `Dental: lab fee ${l.caseNumber} · ${l.workType.replace(/_/g, ' ')}${site} · ${l.vendorName}`.slice(0, 500),
        });
        await this.finish('lab_cases', caseId, { chargeId: charge.id, amountMinor: null, currency: l.currency });
      }
    } catch (err) {
      const message = await this.fail('lab_cases', caseId, err);
      if (err instanceof HttpException) throw err;
      throw new BadRequestException(message);
    }
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT id, charge_status, charge_id, charge_error, lab_fee_minor AS charge_amount_minor FROM plugin_dental.lab_cases WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      caseId, tenantId(),
    );
    return toCamel<ChargeResult>(rows[0]!);
  }

  // ─── Financial summary ────────────────────────────────────────────────────

  /**
   * One view of a patient's dental money: RCM charges (dental ones flagged),
   * the RCM ledger balance, what is still to be done on active plans, and
   * dental work not charged yet. RCM being down returns the plugin's own part
   * with `rcmError`.
   */
  async financialSummary(patientId: string, caller: CallerHeaders) {
    await this.core.getPatient(tenantId(), patientId);
    const procedures = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT p.id, p.encounter_id, p.code, p.name, p.teeth, p.surfaces, p.quadrant, p.arch, p.completed_at, p.clinical_order_id,
              p.charge_status, p.charge_id, p.charge_error, p.charge_amount_minor, p.charge_currency, p.charged_at
         FROM plugin_dental.procedures p
        WHERE p.tenant_id = $1::uuid AND p.patient_id = $2::uuid AND p.status = 'completed'
        ORDER BY p.completed_at DESC LIMIT 500`,
      tenantId(), patientId,
    );
    const labCases = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT id, case_number, work_type, teeth, status, received_at, lab_fee_minor, currency, charge_status, charge_id, charge_error
         FROM plugin_dental.lab_cases
        WHERE tenant_id = $1::uuid AND patient_id = $2::uuid AND lab_fee_minor > 0 AND status IN ('received', 'tried_in', 'fitted', 'remade')
        ORDER BY received_at DESC NULLS LAST LIMIT 200`,
      tenantId(), patientId,
    );
    const planItems = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT pl.id AS plan_id, pl.title, pl.version, pl.status AS plan_status, pl.currency, i.status, i.teeth, i.unit_price_minor, i.discount_minor,
              c.tooth_scope
         FROM plugin_dental.treatment_plans pl
         JOIN plugin_dental.treatment_plan_items i ON i.plan_id = pl.id AND i.tenant_id = pl.tenant_id
         JOIN plugin_dental.procedure_catalog c ON c.id = i.catalog_id AND c.tenant_id = i.tenant_id
        WHERE pl.tenant_id = $1::uuid AND pl.patient_id = $2::uuid AND pl.status IN ('accepted', 'partially_accepted', 'in_progress')`,
      tenantId(), patientId,
    );

    const plans = new Map<string, { planId: string; title: string; version: number; status: string; currency: string; remainingMinor: number; completedMinor: number }>();
    for (const raw of planItems) {
      const r = toCamel<{ planId: string; title: string; version: number; planStatus: string; currency: string; status: string; teeth: number[];
        unitPriceMinor: number | null; discountMinor: number; toothScope: string }>(raw);
      const plan = plans.get(r.planId) ?? { planId: r.planId, title: r.title, version: r.version, status: r.planStatus, currency: r.currency, remainingMinor: 0, completedMinor: 0 };
      const net = itemAmounts({ toothScope: r.toothScope, teeth: r.teeth, unitPriceMinor: r.unitPriceMinor, discountMinor: r.discountMinor }).netMinor;
      if (r.status === 'accepted' || r.status === 'ordered') plan.remainingMinor += net;
      if (r.status === 'completed') plan.completedMinor += net;
      plans.set(r.planId, plan);
    }

    const procs = procedures.map((r) => toCamel<Record<string, unknown>>(r));
    const labs = labCases.map((r) => toCamel<Record<string, unknown>>(r));
    const dentalSources = new Set<string>([
      ...procs.map((p) => (p.clinicalOrderId as string | null) ?? (p.id as string)),
      ...labs.map((l) => l.id as string),
    ]);

    let rcmError: string | null = null;
    let charges: Array<{ id: string; date: string | null; description: string; amountMinor: number | null; status: string; dental: boolean; notes: string | null }> = [];
    let ledger: { balanceMinor: number | null; currency: string | null; totalDebitsMinor: number | null; totalCreditsMinor: number | null } | null = null;
    try {
      const list = await this.api.rcm<RcmCharge[]>(caller, 'GET', `/charges/patient/${patientId}`);
      charges = (Array.isArray(list) ? list : []).filter((c) => c.status !== 'cancelled').map((c) => ({
        id: c.id,
        date: c.chargeDate ? String(c.chargeDate).slice(0, 10) : null,
        description: c.billingItem?.billingDescription ?? c.billingItem?.billingCode ?? 'Charge',
        amountMinor: majorToMinor(c.grossAmount),
        status: c.status,
        dental: !!c.sourceId && dentalSources.has(c.sourceId),
        notes: c.notes ?? null,
      }));
      try {
        const s = await this.api.rcm<{ balance?: unknown; currency?: string; totalDebits?: unknown; totalCredits?: unknown } | null>(
          caller, 'GET', `/patients/${patientId}/ledger/summary`);
        if (s && typeof s === 'object' && 'balance' in s) {
          const balance = Number(s.balance); // negative = credit in the patient's favour
          ledger = { balanceMinor: Number.isFinite(balance) ? Math.round(balance * 100) : null,
            currency: s.currency ?? null, totalDebitsMinor: majorToMinor(s.totalDebits), totalCreditsMinor: majorToMinor(s.totalCredits) };
        }
      } catch (err) {
        if (!(err instanceof HttpException && err.getStatus() === 404)) throw err;
      }
    } catch (err) {
      rcmError = (err as Error).message;
    }

    const sum = (rows: typeof charges, status: string, dentalOnly: boolean) =>
      rows.filter((c) => c.status === status && (!dentalOnly || c.dental)).reduce((t, c) => t + (c.amountMinor ?? 0), 0);
    const notCharged = procs.filter((p) => p.chargeStatus !== 'posted');
    const labsNotCharged = labs.filter((l) => l.chargeStatus !== 'posted' && l.status !== 'remade');

    return {
      currency: procs.find((p) => p.chargeCurrency)?.chargeCurrency ?? [...plans.values()][0]?.currency ?? 'INR',
      rcmError,
      ledger,
      charges: {
        unbilledMinor: sum(charges, 'unbilled', false),
        invoicedMinor: sum(charges, 'invoiced', false),
        dentalUnbilledMinor: sum(charges, 'unbilled', true),
        dentalInvoicedMinor: sum(charges, 'invoiced', true),
        recent: charges.slice(0, 50),
      },
      plans: [...plans.values()],
      plannedRemainingMinor: [...plans.values()].reduce((t, p) => t + p.remainingMinor, 0),
      notCharged: { procedures: notCharged, labCases: labsNotCharged },
      procedures: procs,
    };
  }
}
