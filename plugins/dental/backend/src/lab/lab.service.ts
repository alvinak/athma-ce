import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@zeal/database-clinical';
import { CoreQueries } from '../common/core-queries';
import { requireUuid, rethrowUnique, rule, tenantId, userId } from '../common/request';
import { SqlParams, toCamel } from '../common/sql';
import { addDays, caseNumber, isOverdue, labActions, labTransition, validateLabFields, type LabAction } from '../rules/lab';
import { ilikeAny, likePattern, PATIENT_SEARCH_COLUMNS, type Paging } from '../rules/pagination';

type Tx = { $queryRawUnsafe: PrismaService['$queryRawUnsafe']; $executeRawUnsafe: PrismaService['$executeRawUnsafe'] };

export interface LabCaseView {
  id: string; caseNumber: string; patientId: string; encounterId: string | null; procedureId: string | null; vendorId: string;
  remakeOfId: string | null; workType: string; teeth: number[]; shade: string | null; material: string | null; instructions: string | null;
  dueDate: string | null; status: string; statusReason: string | null; labFeeMinor: number; currency: string;
  chargeId: string | null; chargeStatus: string; chargeError: string | null;
  vendorName: string; patientName: string; mrn: string; procedureCode: string | null; procedureName: string | null;
  overdue: boolean; actions: LabAction[];
  [key: string]: unknown;
}

const CASE_SELECT = `SELECT l.*, v.name AS vendor_name, v.phone AS vendor_phone, v.email AS vendor_email,
    p.mrn, COALESCE(NULLIF(p.display_name, ''), CONCAT(p.first_name, ' ', p.last_name)) AS patient_name,
    pr.code AS procedure_code, pr.name AS procedure_name
  FROM plugin_dental.lab_cases l
  JOIN plugin_dental.lab_vendors v ON v.id = l.vendor_id AND v.tenant_id = l.tenant_id
  JOIN public.patients p ON p.id = l.patient_id AND p.tenant_id = l.tenant_id
  LEFT JOIN plugin_dental.procedures pr ON pr.id = l.procedure_id AND pr.tenant_id = l.tenant_id`;

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Dental lab vendors and cases. A case is draft until sent; sending sets the
 * due date from the vendor's turnaround when none was given. Receiving records
 * the date and (in the controller) posts the lab fee; a remake closes the case
 * as `remade` and opens a new draft linked to it.
 */
@Injectable()
export class LabService {
  constructor(private readonly prisma: PrismaService, private readonly core: CoreQueries) {}

  // ─── Vendors ──────────────────────────────────────────────────────────────

  async vendors(includeInactive: boolean) {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT v.*, (SELECT COUNT(*) FROM plugin_dental.lab_cases l WHERE l.vendor_id = v.id AND l.status = 'sent') AS open_cases
         FROM plugin_dental.lab_vendors v WHERE v.tenant_id = $1::uuid ${includeInactive ? '' : 'AND v.active'} ORDER BY v.name`,
      tenantId(),
    );
    return rows.map((r) => toCamel(r));
  }

  private vendorFields(body: Record<string, unknown>, partial: boolean) {
    const out: Record<string, unknown> = {};
    const text = (k: string, max: number) => {
      if (partial && !(k in body)) return;
      const v = body[k] === undefined || body[k] === null ? '' : String(body[k]).trim();
      if (v.length > max) throw new BadRequestException(`${k} is at most ${max} characters`);
      out[k] = v || null;
    };
    text('name', 150); text('contactName', 120); text('phone', 40); text('email', 150); text('address', 1000);
    if (!partial && !out.name) throw new BadRequestException('name is required');
    if (partial && 'name' in out && !out.name) throw new BadRequestException('name cannot be empty');
    if (!partial || 'turnaroundDays' in body) {
      const d = body.turnaroundDays === undefined || body.turnaroundDays === null || body.turnaroundDays === '' ? 7 : Number(body.turnaroundDays);
      if (!Number.isInteger(d) || d < 1 || d > 90) throw new BadRequestException('turnaroundDays must be 1–90');
      out.turnaroundDays = d;
    }
    if (partial && 'active' in body) out.active = body.active === true || body.active === 'true';
    return out;
  }

  async createVendor(body: Record<string, unknown>) {
    const f = this.vendorFields(body ?? {}, false);
    try {
      const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
        `INSERT INTO plugin_dental.lab_vendors (id, tenant_id, name, contact_name, phone, email, address, turnaround_days, active, created_at, updated_at)
         VALUES (gen_random_uuid(), $1::uuid, $2, $3, $4, $5, $6, $7, true, NOW(), NOW()) RETURNING id`,
        tenantId(), f.name, f.contactName, f.phone, f.email, f.address, f.turnaroundDays,
      );
      return this.vendor(rows[0]!.id);
    } catch (err) {
      return rethrowUnique(err, 'A lab vendor with this name exists');
    }
  }

  async updateVendor(id: string, body: Record<string, unknown>) {
    const f = this.vendorFields(body ?? {}, true);
    const cols: Record<string, string> = { name: 'name', contactName: 'contact_name', phone: 'phone', email: 'email', address: 'address', turnaroundDays: 'turnaround_days', active: 'active' };
    const sets: string[] = []; const params: unknown[] = [id, tenantId()];
    for (const [k, v] of Object.entries(f)) { params.push(v); sets.push(`${cols[k]} = $${params.length}`); }
    if (!sets.length) return this.vendor(id);
    try {
      const n = await this.prisma.$executeRawUnsafe(
        `UPDATE plugin_dental.lab_vendors SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1::uuid AND tenant_id = $2::uuid`, ...params,
      );
      if (n !== 1) throw new NotFoundException('Lab vendor not found');
    } catch (err) {
      if (err instanceof NotFoundException) throw err;
      return rethrowUnique(err, 'A lab vendor with this name exists');
    }
    return this.vendor(id);
  }

  private async vendor(id: string) {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      'SELECT * FROM plugin_dental.lab_vendors WHERE id = $1::uuid AND tenant_id = $2::uuid', id, tenantId(),
    );
    if (!rows[0]) throw new NotFoundException('Lab vendor not found');
    return toCamel(rows[0]);
  }

  // ─── Cases ────────────────────────────────────────────────────────────────

  private view(r: Record<string, unknown>): LabCaseView {
    const c = toCamel<Record<string, unknown>>(r);
    const raw = c.dueDate as Date | string | null;
    const due = raw ? (raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw).slice(0, 10)) : null;
    const status = String(c.status);
    return { ...c, dueDate: due, overdue: isOverdue(status, due, today()), actions: labActions(status) } as LabCaseView;
  }

  /** The lab worklist: open cases by default, oldest due first. */
  async worklist(q: { status?: string; vendorId?: string; overdue?: string; search?: string }, paging: Paging) {
    const sql = new SqlParams().where('l.tenant_id = {}::uuid', tenantId());
    if (q.status === 'open' || !q.status) sql.where("l.status IN ('draft', 'sent', 'received', 'tried_in')");
    else if (q.status !== 'all') sql.where('l.status = {}', q.status);
    if (q.vendorId) sql.where('l.vendor_id = {}::uuid', requireUuid(q.vendorId, 'vendorId'));
    if (q.overdue === 'true') sql.where("l.status = 'sent' AND l.due_date < CURRENT_DATE");
    if (q.search?.trim()) {
      const ph = sql.bind(likePattern(q.search.trim()));
      sql.where(`(${ilikeAny([...PATIENT_SEARCH_COLUMNS, 'l.case_number'], ph)})`);
    }
    const where = sql.whereSql();
    const [rows, total] = await Promise.all([
      this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
        `${CASE_SELECT} ${where} ORDER BY l.due_date ASC NULLS LAST, l.created_at ASC LIMIT ${paging.limit} OFFSET ${paging.offset}`, ...sql.values,
      ),
      this.prisma.$queryRawUnsafe<Array<{ n: bigint }>>(
        `SELECT COUNT(*) AS n FROM plugin_dental.lab_cases l JOIN public.patients p ON p.id = l.patient_id AND p.tenant_id = l.tenant_id ${where}`, ...sql.values,
      ),
    ]);
    return { items: rows.map((r) => this.view(r)), total: Number(total[0]?.n ?? 0), page: paging.page, limit: paging.limit };
  }

  async listForPatient(patientId: string) {
    await this.core.getPatient(tenantId(), patientId);
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `${CASE_SELECT} WHERE l.tenant_id = $1::uuid AND l.patient_id = $2::uuid ORDER BY l.created_at DESC LIMIT 200`, tenantId(), patientId,
    );
    return rows.map((r) => this.view(r));
  }

  async get(id: string) {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `${CASE_SELECT} WHERE l.id = $1::uuid AND l.tenant_id = $2::uuid`, id, tenantId(),
    );
    if (!rows[0]) throw new NotFoundException('Lab case not found');
    const events = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      'SELECT id, event, from_status, to_status, reason, actor_id, created_at FROM plugin_dental.lab_case_events WHERE case_id = $1::uuid AND tenant_id = $2::uuid ORDER BY created_at',
      id, tenantId(),
    );
    const remakes = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      'SELECT id, case_number, status FROM plugin_dental.lab_cases WHERE remake_of_id = $1::uuid AND tenant_id = $2::uuid ORDER BY created_at', id, tenantId(),
    );
    return { ...this.view(rows[0]), events: events.map((e) => toCamel(e)), remakes: remakes.map((r) => toCamel(r)) };
  }

  private async nextNumber(tx: Tx): Promise<string> {
    const year = new Date().getUTCFullYear();
    // One number at a time per tenant; the lock is released at commit.
    await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext('dental_lab_case:' || $1::text))`, tenantId());
    const rows = await tx.$queryRawUnsafe<Array<{ max: number | null }>>(
      `SELECT MAX(CAST(SPLIT_PART(case_number, '-', 3) AS int)) AS max FROM plugin_dental.lab_cases WHERE tenant_id = $1::uuid AND case_number LIKE $2`,
      tenantId(), `LC-${year}-%`,
    );
    return caseNumber(year, (rows[0]?.max ?? 0) + 1);
  }

  private static async event(tx: Tx, caseId: string, event: string, from: string | null, to: string | null, reason: string | null) {
    await tx.$executeRawUnsafe(
      `INSERT INTO plugin_dental.lab_case_events (id, tenant_id, case_id, event, from_status, to_status, reason, actor_id, created_at)
       VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3, $4, $5, $6, $7::uuid, clock_timestamp())`,
      tenantId(), caseId, event, from, to, reason, userId(),
    );
  }

  private async procedureOf(patientId: string, procedureId: string) {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ patient_id: string; encounter_id: string; teeth: number[]; status: string }>>(
      'SELECT patient_id, encounter_id, teeth, status FROM plugin_dental.procedures WHERE id = $1::uuid AND tenant_id = $2::uuid', procedureId, tenantId(),
    );
    const p = rows[0];
    if (!p || p.patient_id !== patientId) throw new BadRequestException('procedureId does not belong to this patient');
    if (p.status === 'cancelled') throw new BadRequestException('The procedure is cancelled');
    return p;
  }

  async create(patientId: string, body: Record<string, unknown>, opts: { remakeOf?: Record<string, unknown> } = {}) {
    await this.core.getPatient(tenantId(), patientId);
    const vendorId = requireUuid(body?.vendorId, 'vendorId');
    const vendor = await this.vendor(vendorId);
    if (!vendor.active) throw new BadRequestException('The lab vendor is inactive');
    const procedureId = body?.procedureId ? requireUuid(body.procedureId, 'procedureId') : null;
    const proc = procedureId ? await this.procedureOf(patientId, procedureId) : null;
    let encounterId = body?.encounterId ? requireUuid(body.encounterId, 'encounterId') : proc?.encounter_id ?? null;
    if (encounterId) await this.core.assertEncounterOfPatient(tenantId(), patientId, encounterId);
    const fields = rule(() => validateLabFields({ ...body, teeth: body?.teeth ?? proc?.teeth ?? [] }));
    const remakeOfId = (opts.remakeOf?.id as string | undefined) ?? null;
    if (remakeOfId) encounterId = encounterId ?? (opts.remakeOf?.encounterId as string | null) ?? null;

    return this.prisma.$transaction(async (tx) => {
      const number = await this.nextNumber(tx);
      const rows = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        `INSERT INTO plugin_dental.lab_cases
           (id, tenant_id, case_number, patient_id, encounter_id, procedure_id, vendor_id, remake_of_id, work_type, teeth, shade, material,
            instructions, due_date, status, lab_fee_minor, currency, created_by, updated_by, created_at, updated_at)
         VALUES (gen_random_uuid(), $1::uuid, $2, $3::uuid, $4::uuid, $5::uuid, $6::uuid, $7::uuid, $8, $9::smallint[], $10, $11, $12, $13::date,
                 'draft', $14, 'INR', $15::uuid, $15::uuid, NOW(), NOW())
         RETURNING id`,
        tenantId(), number, patientId, encounterId, procedureId, vendorId, remakeOfId, fields.workType, fields.teeth ?? [], fields.shade ?? null,
        fields.material ?? null, fields.instructions ?? null, fields.dueDate ?? null, fields.labFeeMinor ?? 0, userId(),
      );
      const id = rows[0]!.id;
      await LabService.event(tx, id, remakeOfId ? 'remake_created' : 'created', null, 'draft', remakeOfId ? String(opts.remakeOf?.reason ?? '') : null);
      return id;
    }).then((id) => this.get(id));
  }

  async update(id: string, body: Record<string, unknown>) {
    const current = await this.get(id);
    rule(() => labTransition(String(current.status), 'edit'));
    const fields = rule(() => validateLabFields(body ?? {}, true));
    const merged = { workType: current.workType, teeth: current.teeth, ...fields };
    rule(() => validateLabFields(merged as Record<string, unknown>)); // whole-case checks (teeth for tooth-borne work)
    const cols: Record<string, [string, string]> = {
      workType: ['work_type', ''], teeth: ['teeth', '::smallint[]'], shade: ['shade', ''], material: ['material', ''],
      instructions: ['instructions', ''], dueDate: ['due_date', '::date'], labFeeMinor: ['lab_fee_minor', ''],
    };
    const sets: string[] = []; const params: unknown[] = [id, tenantId(), userId()];
    for (const [k, v] of Object.entries(fields)) { params.push(v); sets.push(`${cols[k]![0]} = $${params.length}${cols[k]![1]}`); }
    if ('vendorId' in (body ?? {})) {
      const vendor = await this.vendor(requireUuid(body.vendorId, 'vendorId'));
      if (!vendor.active) throw new BadRequestException('The lab vendor is inactive');
      params.push(vendor.id); sets.push(`vendor_id = $${params.length}::uuid`);
    }
    if (!sets.length) return current;
    const n = await this.prisma.$executeRawUnsafe(
      `UPDATE plugin_dental.lab_cases SET ${sets.join(', ')}, updated_by = $3::uuid, updated_at = NOW()
        WHERE id = $1::uuid AND tenant_id = $2::uuid AND status = 'draft'`, ...params,
    );
    if (n !== 1) throw new ConflictException('The case changed; reload and try again');
    return this.get(id);
  }

  /** send, receive, try_in, fit, cancel; remake has its own method. */
  async act(id: string, action: Exclude<LabAction, 'edit' | 'remake'>, body: Record<string, unknown>) {
    const current = await this.get(id);
    const from = String(current.status);
    const to = rule(() => labTransition(from, action));
    const reason = body?.reason ? String(body.reason).trim().slice(0, 1000) : null;
    if (action === 'cancel' && !reason) throw new BadRequestException('A reason is required');
    const params: unknown[] = [id, tenantId(), to, from, userId(), reason];
    let extra = '';
    if (action === 'send') {
      let due = (current.dueDate as string | null) ?? null;
      if (!due) {
        const v = await this.vendor(String(current.vendorId));
        due = addDays(today(), Number(v.turnaroundDays ?? 7));
      }
      params.push(due); extra = `, sent_at = NOW(), due_date = $${params.length}::date`;
    }
    if (action === 'receive') extra = ', received_at = NOW()';
    if (action === 'try_in') extra = ', tried_in_at = NOW()';
    if (action === 'fit') extra = ', fitted_at = NOW()';
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.$executeRawUnsafe(
        `UPDATE plugin_dental.lab_cases SET status = $3, status_reason = COALESCE($6, status_reason), updated_by = $5::uuid, updated_at = NOW()${extra}
          WHERE id = $1::uuid AND tenant_id = $2::uuid AND status = $4`, ...params,
      );
      if (n !== 1) throw new ConflictException('The case changed; reload and try again');
      await LabService.event(tx, id, action, from, to, reason);
    });
    return this.get(id);
  }

  /** Closes the case as `remade` and opens a new draft with the same work (body may change it). */
  async remake(id: string, body: Record<string, unknown>) {
    const current = await this.get(id);
    const from = String(current.status);
    rule(() => labTransition(from, 'remake'));
    const reason = body?.reason ? String(body.reason).trim().slice(0, 1000) : '';
    if (!reason) throw new BadRequestException('A reason is required');
    const n = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.$executeRawUnsafe(
        `UPDATE plugin_dental.lab_cases SET status = 'remade', status_reason = $4, updated_by = $5::uuid, updated_at = NOW()
          WHERE id = $1::uuid AND tenant_id = $2::uuid AND status = $3`, id, tenantId(), from, reason, userId(),
      );
      if (updated === 1) await LabService.event(tx, id, 'remake', from, 'remade', reason);
      return updated;
    });
    if (n !== 1) throw new ConflictException('The case changed; reload and try again');
    return this.create(String(current.patientId), {
      vendorId: body?.vendorId ?? current.vendorId,
      procedureId: current.procedureId,
      encounterId: current.encounterId,
      workType: current.workType,
      teeth: current.teeth,
      shade: body?.shade ?? current.shade,
      material: body?.material ?? current.material,
      instructions: body?.instructions ?? `Remake of ${current.caseNumber}: ${reason}${current.instructions ? `\n${current.instructions}` : ''}`,
      labFeeMinor: body?.labFeeMinor ?? 0,
    }, { remakeOf: { id, reason, encounterId: current.encounterId } });
  }
}
