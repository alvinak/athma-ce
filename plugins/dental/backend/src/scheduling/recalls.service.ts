import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@zeal/database-clinical';
import { CoreQueries } from '../common/core-queries';
import { DentalSettings } from '../common/dental-settings';
import { rule, tenantId, userId } from '../common/request';
import { SqlParams, toCamel } from '../common/sql';
import { ilikeAny, likePattern, PATIENT_SEARCH_COLUMNS, type Paging } from '../rules/pagination';
import {
  addMonths, RECALL_KINDS, RECALL_STATUSES, RECALL_TRIGGERS, recallFor, recallUrgency, REPLACES, validateContact, validateRecall,
} from '../rules/recall';
import { zonedParts } from '../rules/scheduling';

const SELECT = `SELECT r.*, p.mrn, COALESCE(NULLIF(p.display_name, ''), CONCAT(p.first_name, ' ', p.last_name)) AS patient_name,
    p.phone_number AS patient_phone
  FROM plugin_dental.recalls r
  JOIN public.patients p ON p.id = r.patient_id AND p.tenant_id = r.tenant_id`;

const dateOnly = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d ?? ''));

/**
 * Recalls: when a patient is due back. Completing a hygiene, perio or exam
 * procedure sets the next one (rules/recall.ts); staff log contact attempts
 * and book the recall from the booking dialog.
 */
@Injectable()
export class RecallsService {
  constructor(private readonly prisma: PrismaService, private readonly core: CoreQueries, private readonly settings: DentalSettings) {}

  private async today(facility?: string | null): Promise<string> {
    return zonedParts(Date.now(), await this.settings.timezone(tenantId(), facility ?? null)).date;
  }

  private view(r: Record<string, unknown>, today: string): Record<string, unknown> & { status: string; kind: string; notes: string | null; dueDate: string } {
    const v = toCamel<Record<string, unknown> & { status: string; kind: string; notes: string | null }>(r);
    const dueDate = dateOnly(v.dueDate);
    return { ...v, dueDate, urgency: recallUrgency(v.status as string, dueDate, today) };
  }

  async list(q: { status?: string; kind?: string; urgency?: string; dueFrom?: string; dueTo?: string; search?: string }, paging: Paging, facility: string | null) {
    const today = await this.today(facility);
    const sql = new SqlParams().where('r.tenant_id = {}::uuid', tenantId());
    const status = q.status || 'due';
    if (status !== 'all') {
      if (!(RECALL_STATUSES as readonly string[]).includes(status)) throw new BadRequestException(`status must be all or one of ${RECALL_STATUSES.join(', ')}`);
      sql.where('r.status = {}', status);
    }
    if (q.kind) sql.where('r.kind = {}', q.kind);
    if (q.urgency === 'overdue') sql.where('r.due_date < {}::date', today);
    else if (q.urgency === 'due_soon') {
      const ph = sql.bind(today);
      sql.where(`r.due_date >= ${ph}::date AND r.due_date <= (${ph}::date + 30)`);
    } else if (q.urgency === 'later') sql.where('r.due_date > ({}::date + 30)', today);
    else if (q.urgency) throw new BadRequestException('urgency must be overdue, due_soon or later');
    const isDate = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
    if (q.dueFrom) { if (!isDate(q.dueFrom)) throw new BadRequestException('dueFrom must be YYYY-MM-DD'); sql.where('r.due_date >= {}::date', q.dueFrom); }
    if (q.dueTo) { if (!isDate(q.dueTo)) throw new BadRequestException('dueTo must be YYYY-MM-DD'); sql.where('r.due_date <= {}::date', q.dueTo); }
    if (q.search?.trim()) sql.where(ilikeAny(PATIENT_SEARCH_COLUMNS, sql.bind(likePattern(q.search.trim()))));
    const where = sql.whereSql();
    const [rows, total] = await Promise.all([
      this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
        `${SELECT} ${where} ORDER BY r.due_date, r.created_at LIMIT ${paging.limit} OFFSET ${paging.offset}`, ...sql.values,
      ),
      this.prisma.$queryRawUnsafe<Array<{ n: bigint }>>(
        `SELECT COUNT(*) AS n FROM plugin_dental.recalls r JOIN public.patients p ON p.id = r.patient_id AND p.tenant_id = r.tenant_id ${where}`, ...sql.values,
      ),
    ]);
    return { items: rows.map((r) => this.view(r, today)), total: Number(total[0]?.n ?? 0), page: paging.page, limit: paging.limit, today };
  }

  async forPatient(patientId: string) {
    const today = await this.today();
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `${SELECT} WHERE r.tenant_id = $1::uuid AND r.patient_id = $2::uuid ORDER BY r.due_date DESC LIMIT 100`, tenantId(), patientId,
    );
    return rows.map((r) => this.view(r, today));
  }

  async get(id: string) {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `${SELECT} WHERE r.id = $1::uuid AND r.tenant_id = $2::uuid`, id, tenantId(),
    );
    if (!rows[0]) throw new NotFoundException('Recall not found');
    const contacts = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      'SELECT id, method, outcome, note, actor_id, created_at FROM plugin_dental.recall_contacts WHERE tenant_id = $1::uuid AND recall_id = $2::uuid ORDER BY created_at DESC',
      tenantId(), id,
    );
    return { ...this.view(rows[0], await this.today()), contacts: contacts.map((c) => toCamel(c)) };
  }

  /** A recall made by hand; one open recall per kind. */
  async create(patientId: string, body: Record<string, unknown>) {
    await this.core.getPatient(tenantId(), patientId);
    const v = rule(() => validateRecall(body ?? {}));
    const open = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      "SELECT id FROM plugin_dental.recalls WHERE tenant_id = $1::uuid AND patient_id = $2::uuid AND kind = $3 AND status IN ('due', 'booked')",
      tenantId(), patientId, v.kind,
    );
    if (open.length) throw new ConflictException(`The patient already has an open ${v.kind.replace('_', ' ')} recall`);
    const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `INSERT INTO plugin_dental.recalls (id, tenant_id, patient_id, kind, due_date, status, notes, created_by, created_at, updated_at)
       VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3, $4::date, 'due', $5, $6::uuid, NOW(), NOW()) RETURNING id`,
      tenantId(), patientId, v.kind, v.dueDate, v.notes, userId(),
    );
    return this.get(rows[0]!.id);
  }

  async update(id: string, body: Record<string, unknown>) {
    const cur = await this.get(id);
    if (!['due', 'booked'].includes(cur.status as string)) throw new BadRequestException(`A ${cur.status} recall cannot be changed`);
    const v = rule(() => validateRecall({ kind: cur.kind, dueDate: body?.dueDate ?? cur.dueDate, notes: 'notes' in (body ?? {}) ? body.notes : cur.notes }));
    await this.prisma.$executeRawUnsafe(
      'UPDATE plugin_dental.recalls SET due_date = $3::date, notes = $4, updated_at = NOW() WHERE id = $1::uuid AND tenant_id = $2::uuid',
      id, tenantId(), v.dueDate, v.notes,
    );
    return this.get(id);
  }

  async cancel(id: string, body: Record<string, unknown>) {
    const cur = await this.get(id);
    if (cur.status !== 'due') throw new BadRequestException(cur.status === 'booked' ? 'Cancel the booked visit first' : `The recall is already ${cur.status}`);
    const reason = body?.reason ? String(body.reason).trim() : '';
    if (!reason) throw new BadRequestException('A reason is required');
    if (reason.length > 500) throw new BadRequestException('reason is at most 500 characters');
    await this.prisma.$executeRawUnsafe(
      "UPDATE plugin_dental.recalls SET status = 'cancelled', closed_reason = $3, updated_at = NOW() WHERE id = $1::uuid AND tenant_id = $2::uuid",
      id, tenantId(), reason,
    );
    return this.get(id);
  }

  async addContact(id: string, body: Record<string, unknown>) {
    const cur = await this.get(id);
    if (!['due', 'booked'].includes(cur.status as string)) throw new BadRequestException(`A ${cur.status} recall is closed`);
    const c = rule(() => validateContact(body ?? {}));
    await this.prisma.$transaction([
      this.prisma.$executeRawUnsafe(
        `INSERT INTO plugin_dental.recall_contacts (id, tenant_id, recall_id, method, outcome, note, actor_id, created_at)
         VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3, $4, $5, $6::uuid, NOW())`,
        tenantId(), id, c.method, c.outcome, c.note, userId(),
      ),
      this.prisma.$executeRawUnsafe(
        'UPDATE plugin_dental.recalls SET contact_count = contact_count + 1, last_contact_at = NOW(), updated_at = NOW() WHERE id = $1::uuid AND tenant_id = $2::uuid',
        id, tenantId(),
      ),
    ]);
    return this.get(id);
  }

  /**
   * After procedures are completed: sets the recall they call for and closes
   * the open recalls it replaces. Safe to repeat (one recall per source procedure).
   */
  async afterCompletion(patientId: string, procedures: Array<{ id: string; code: string; status?: string }>, facility: string | null) {
    const done = procedures.filter((p) => !p.status || p.status === 'completed');
    const months = await this.settings.recallIntervalMonths(tenantId(), facility);
    const next = recallFor(done.map((p) => p.code), months);
    if (!next) return null;
    const trigger = RECALL_TRIGGERS.find((t) => t.kind === next.kind)!;
    const source = done.find((p) => trigger.codes.includes(p.code))!;
    const existing = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      'SELECT id FROM plugin_dental.recalls WHERE tenant_id = $1::uuid AND source_procedure_id = $2::uuid', tenantId(), source.id,
    );
    if (existing[0]) return this.get(existing[0].id);
    const dueDate = addMonths(await this.today(facility), next.months);
    const id = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        `UPDATE plugin_dental.recalls SET status = 'completed', closed_reason = $4, updated_at = NOW()
          WHERE tenant_id = $1::uuid AND patient_id = $2::uuid AND status IN ('due', 'booked') AND kind = ANY($3::text[])`,
        tenantId(), patientId, REPLACES[next.kind], `Replaced after ${source.code}`,
      );
      const rows = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        `INSERT INTO plugin_dental.recalls (id, tenant_id, patient_id, kind, due_date, status, interval_months, source_procedure_id, created_by, created_at, updated_at)
         VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3, $4::date, 'due', $5, $6::uuid, $7::uuid, NOW(), NOW()) RETURNING id`,
        tenantId(), patientId, next.kind, dueDate, next.months, source.id, userId(),
      );
      return rows[0]!.id;
    });
    return this.get(id);
  }

  static reference() {
    return { kinds: RECALL_KINDS, statuses: RECALL_STATUSES, triggers: RECALL_TRIGGERS };
  }
}

