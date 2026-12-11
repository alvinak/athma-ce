import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@zeal/database-clinical';
import { CoreQueries } from '../common/core-queries';
import { requireUuid, rule, tenantId, userId } from '../common/request';
import { SqlParams, toCamel } from '../common/sql';
import { ilikeAny, likePattern, PATIENT_SEARCH_COLUMNS, type Paging } from '../rules/pagination';
import { validateWaitlist, WAITLIST_STATUSES } from '../rules/scheduling';
import { BookingService } from './booking.service';

const SELECT = `SELECT w.*, p.mrn, COALESCE(NULLIF(p.display_name, ''), CONCAT(p.first_name, ' ', p.last_name)) AS patient_name
  FROM plugin_dental.waitlist_entries w
  JOIN public.patients p ON p.id = w.patient_id AND p.tenant_id = w.tenant_id`;

const dateOnly = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ?? null);

/**
 * Patients waiting for an earlier or a suitable slot. An entry is waiting
 * until offered, booked (from the booking dialog) or removed with a reason.
 * Its length is the procedures' time with the patient unless given.
 */
@Injectable()
export class WaitlistService {
  constructor(private readonly prisma: PrismaService, private readonly core: CoreQueries, private readonly booking: BookingService) {}

  private view(r: Record<string, unknown>) {
    const v = toCamel<Record<string, unknown>>(r);
    return { ...v, earliestDate: dateOnly(v.earliestDate), latestDate: dateOnly(v.latestDate) };
  }

  async list(q: { facilityId?: string; status?: string; dentistId?: string; priority?: string; fitsMinutes?: string; search?: string }, paging: Paging) {
    const sql = new SqlParams().where('w.tenant_id = {}::uuid', tenantId());
    if (q.facilityId) sql.where('w.facility_id = {}::uuid', requireUuid(q.facilityId, 'facilityId'));
    if (!q.status || q.status === 'open') sql.where("w.status IN ('waiting', 'offered')");
    else if (q.status !== 'all') {
      if (!(WAITLIST_STATUSES as readonly string[]).includes(q.status)) throw new BadRequestException(`status must be open, all or one of ${WAITLIST_STATUSES.join(', ')}`);
      sql.where('w.status = {}', q.status);
    }
    if (q.dentistId) sql.where('(w.dentist_staff_id IS NULL OR w.dentist_staff_id = {}::uuid)', requireUuid(q.dentistId, 'dentistId'));
    if (q.priority) sql.where('w.priority = {}', q.priority);
    if (q.fitsMinutes) {
      const n = Number(q.fitsMinutes);
      if (!Number.isInteger(n) || n < 5) throw new BadRequestException('fitsMinutes must be a whole number of minutes');
      sql.where('(w.duration_minutes IS NULL OR w.duration_minutes <= {})', n);
    }
    if (q.search?.trim()) sql.where(ilikeAny(PATIENT_SEARCH_COLUMNS, sql.bind(likePattern(q.search.trim()))));
    const where = sql.whereSql();
    const [rows, total] = await Promise.all([
      this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
        `${SELECT} ${where} ORDER BY CASE w.priority WHEN 'urgent' THEN 0 WHEN 'soon' THEN 1 ELSE 2 END, w.created_at
         LIMIT ${paging.limit} OFFSET ${paging.offset}`, ...sql.values,
      ),
      this.prisma.$queryRawUnsafe<Array<{ n: bigint }>>(
        `SELECT COUNT(*) AS n FROM plugin_dental.waitlist_entries w JOIN public.patients p ON p.id = w.patient_id AND p.tenant_id = w.tenant_id ${where}`,
        ...sql.values,
      ),
    ]);
    return { items: rows.map((r) => this.view(r)), total: Number(total[0]?.n ?? 0), page: paging.page, limit: paging.limit };
  }

  async forPatient(patientId: string) {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `${SELECT} WHERE w.tenant_id = $1::uuid AND w.patient_id = $2::uuid ORDER BY w.created_at DESC LIMIT 100`, tenantId(), patientId,
    );
    return rows.map((r) => this.view(r));
  }

  async get(id: string) {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `${SELECT} WHERE w.id = $1::uuid AND w.tenant_id = $2::uuid`, id, tenantId(),
    );
    if (!rows[0]) throw new NotFoundException('Waitlist entry not found');
    return this.view(rows[0]);
  }

  private async duration(patientId: string, v: ReturnType<typeof validateWaitlist>): Promise<number | null> {
    if (v.durationMinutes !== null) return v.durationMinutes;
    if (!v.procedureCodes.length) return null;
    const set = await this.booking.procedureSet(patientId, { procedureCodes: v.procedureCodes });
    return (await this.booking.quoteFor(set, null, undefined)).procedureMinutes;
  }

  async create(body: Record<string, unknown>, facility: string) {
    const patientId = requireUuid(body.patientId, 'patientId');
    await this.core.getPatient(tenantId(), patientId);
    const dentistId = body.dentistId ? requireUuid(body.dentistId, 'dentistId') : null;
    const v = rule(() => validateWaitlist(body));
    const duration = await this.duration(patientId, v);
    const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `INSERT INTO plugin_dental.waitlist_entries (id, tenant_id, facility_id, patient_id, dentist_staff_id, procedure_codes, duration_minutes,
         earliest_date, latest_date, day_parts, priority, status, notes, created_by, created_at, updated_at)
       VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::text[], $6, $7::date, $8::date, $9::text[], $10, 'waiting', $11, $12::uuid, NOW(), NOW())
       RETURNING id`,
      tenantId(), facility, patientId, dentistId, v.procedureCodes, duration, v.earliestDate, v.latestDate, v.dayParts, v.priority, v.notes, userId(),
    );
    return this.get(rows[0]!.id);
  }

  /** Changes an open entry; fields left out keep their values. */
  async update(id: string, body: Record<string, unknown>) {
    const cur = await this.get(id) as Record<string, unknown>;
    if (!['waiting', 'offered'].includes(cur.status as string)) throw new BadRequestException(`A ${cur.status} entry cannot be changed`);
    const merged: Record<string, unknown> = {
      procedureCodes: cur.procedureCodes, durationMinutes: 'procedureCodes' in body && !('durationMinutes' in body) ? null : cur.durationMinutes,
      earliestDate: cur.earliestDate, latestDate: cur.latestDate, dayParts: cur.dayParts, priority: cur.priority, notes: cur.notes, ...body,
    };
    const v = rule(() => validateWaitlist(merged));
    const dentistId = 'dentistId' in body ? (body.dentistId ? requireUuid(body.dentistId, 'dentistId') : null) : (cur.dentistStaffId as string | null);
    const duration = await this.duration(cur.patientId as string, v);
    await this.prisma.$executeRawUnsafe(
      `UPDATE plugin_dental.waitlist_entries SET dentist_staff_id = $3::uuid, procedure_codes = $4::text[], duration_minutes = $5,
         earliest_date = $6::date, latest_date = $7::date, day_parts = $8::text[], priority = $9, notes = $10, updated_at = NOW()
        WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      id, tenantId(), dentistId, v.procedureCodes, duration, v.earliestDate, v.latestDate, v.dayParts, v.priority, v.notes,
    );
    return this.get(id);
  }

  /** Records that a slot was offered (by phone etc.); the entry stays open until booked or removed. */
  async offer(id: string, body: Record<string, unknown>) {
    const cur = await this.get(id) as Record<string, unknown>;
    if (!['waiting', 'offered'].includes(cur.status as string)) throw new BadRequestException(`A ${cur.status} entry cannot be offered a slot`);
    const note = body?.note ? String(body.note).trim().slice(0, 500) : null;
    await this.prisma.$executeRawUnsafe(
      "UPDATE plugin_dental.waitlist_entries SET status = 'offered', status_reason = $3, updated_at = NOW() WHERE id = $1::uuid AND tenant_id = $2::uuid",
      id, tenantId(), note,
    );
    return this.get(id);
  }

  async remove(id: string, body: Record<string, unknown>) {
    const cur = await this.get(id) as Record<string, unknown>;
    if (!['waiting', 'offered'].includes(cur.status as string)) throw new BadRequestException(`A ${cur.status} entry cannot be removed`);
    const reason = body?.reason ? String(body.reason).trim() : '';
    if (!reason) throw new BadRequestException('A reason is required');
    if (reason.length > 500) throw new BadRequestException('reason is at most 500 characters');
    await this.prisma.$executeRawUnsafe(
      "UPDATE plugin_dental.waitlist_entries SET status = 'removed', status_reason = $3, updated_at = NOW() WHERE id = $1::uuid AND tenant_id = $2::uuid",
      id, tenantId(), reason,
    );
    return this.get(id);
  }
}
