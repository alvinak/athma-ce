import { BadRequestException, ConflictException, HttpException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@zeal/database-clinical';
import { CoreApiClient, type CallerHeaders } from '../common/core-api.client';
import { CoreQueries } from '../common/core-queries';
import { DentalSettings } from '../common/dental-settings';
import { requireUuid, rule, tenantId, userId } from '../common/request';
import { toCamel } from '../common/sql';
import {
  ACTION_STATUS, boardActions, findStarts, holdReleaseAt, overlaps, quoteDuration, roundUp, subtract, VISIT_TYPES, zonedDay, zonedParts,
  zonedTime, type BoardAction, type DurationInput, type DurationQuote, type Interval, type VisitType,
} from '../rules/scheduling';
import { ChairsService, type ChairView } from './chairs.service';

const MIN = 60_000;
const HOUR = 60 * MIN;
type Row = Record<string, unknown>;

/** Plan items that can still be booked. */
const BOOKABLE_ITEM_STATUSES = ['proposed', 'accepted', 'deferred', 'ordered'];

export interface ProcedureSet {
  codes: string[];
  planItemIds: string[];
  inputs: DurationInput[];
}

const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

function requireTime(v: unknown, name: string): Date {
  const d = typeof v === 'string' ? new Date(v) : null;
  if (!d || Number.isNaN(d.getTime())) throw new BadRequestException(`${name} must be an ISO date-time`);
  return d;
}

function text(v: unknown, name: string, max: number): string | null {
  const s = v === undefined || v === null ? '' : String(v).trim();
  if (s.length > max) throw new BadRequestException(`${name} is at most ${max} characters`);
  return s || null;
}

/**
 * Dental chair booking on top of core scheduling. Core owns the appointment,
 * its resources, conflicts and status; the plugin adds the duration quote,
 * the chair's set-up and cleanup windows, emergency holds and the board.
 *
 * A booking is three core calls (appointment with dentist and assistant,
 * chair allocation with buffers) plus the plugin's meta row. Core booking is
 * not transactional, so a failed step cancels the core appointment again.
 */
@Injectable()
export class BookingService {
  private readonly logger = new Logger('DentalBooking');

  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreQueries,
    private readonly api: CoreApiClient,
    private readonly settings: DentalSettings,
    private readonly chairs: ChairsService,
  ) {}

  // ─── Durations ────────────────────────────────────────────────────────────

  /**
   * The procedures a visit is for: catalogue codes (`procedures: [{ code, teeth }]`
   * or `procedureCodes`) and treatment plan items of the patient (`planItemIds`).
   */
  async procedureSet(patientId: string | null, body: Row): Promise<ProcedureSet> {
    const wanted: Array<{ code: string; teeth: number; planItemId?: string }> = [];
    if (Array.isArray(body.procedures)) {
      for (const p of body.procedures as Row[]) {
        const teeth = Array.isArray(p?.teeth) ? p.teeth.length : Number(p?.teeth ?? 0);
        wanted.push({ code: String(p?.code ?? '').trim(), teeth: Number.isFinite(teeth) && teeth > 0 ? Math.min(32, Math.trunc(teeth)) : 0 });
      }
    } else if (Array.isArray(body.procedureCodes)) {
      for (const c of body.procedureCodes) wanted.push({ code: String(c).trim(), teeth: 0 });
    }
    const planItemIds = Array.isArray(body.planItemIds) ? [...new Set(body.planItemIds.map((x) => requireUuid(x, 'planItemIds')))] : [];
    if (planItemIds.length) {
      if (!patientId) throw new BadRequestException('patientId is required with planItemIds');
      const items = await this.prisma.$queryRawUnsafe<Array<{ id: string; code: string; teeth: number[]; status: string }>>(
        `SELECT i.id, i.code, i.teeth, i.status FROM plugin_dental.treatment_plan_items i
           JOIN plugin_dental.treatment_plans p ON p.id = i.plan_id AND p.tenant_id = i.tenant_id
          WHERE i.tenant_id = $1::uuid AND p.patient_id = $2::uuid AND i.id = ANY($3::uuid[])`,
        tenantId(), patientId, planItemIds,
      );
      if (items.length !== planItemIds.length) throw new BadRequestException('A plan item was not found for this patient');
      const closed = items.find((i) => !BOOKABLE_ITEM_STATUSES.includes(i.status));
      if (closed) throw new BadRequestException(`Plan item ${closed.code} is ${closed.status} and cannot be booked`);
      for (const i of items) wanted.push({ code: i.code, teeth: i.teeth?.length ?? 0, planItemId: i.id });
    }
    if (wanted.length > 20) throw new BadRequestException('At most 20 procedures in one visit');
    if (wanted.some((w) => !w.code)) throw new BadRequestException('Every procedure needs a code');
    const codes = [...new Set(wanted.map((w) => w.code))];
    const catalog = codes.length
      ? await this.prisma.$queryRawUnsafe<Array<{ code: string; prep_minutes: number; base_minutes: number; per_tooth_minutes: number; cleanup_minutes: number }>>(
        `SELECT code, prep_minutes, base_minutes, per_tooth_minutes, cleanup_minutes FROM plugin_dental.procedure_catalog
          WHERE tenant_id = $1::uuid AND code = ANY($2::text[]) AND active`, tenantId(), codes,
      )
      : [];
    const byCode = new Map(catalog.map((c) => [c.code, c]));
    const missing = codes.filter((c) => !byCode.has(c));
    if (missing.length) throw new BadRequestException(`Unknown procedure codes: ${missing.join(', ')}`);
    return {
      codes,
      planItemIds,
      inputs: wanted.map((w) => {
        const c = byCode.get(w.code)!;
        return {
          code: w.code, teeth: w.teeth, prepMinutes: Number(c.prep_minutes), baseMinutes: Number(c.base_minutes),
          perToothMinutes: Number(c.per_tooth_minutes), cleanupMinutes: Number(c.cleanup_minutes),
        };
      }),
    };
  }

  /** The visit's duration on a chair; `durationMinutes` overrides the time with the patient. */
  async quoteFor(set: ProcedureSet, chair: Pick<ChairView, 'defaultCleanupMinutes' | 'facilityId'> | null, durationMinutes: unknown): Promise<DurationQuote> {
    const fallback = chair?.defaultCleanupMinutes ?? (await this.settings.defaultCleanupMinutes(tenantId(), chair?.facilityId ?? null));
    const quote = rule(() => quoteDuration(set.inputs, { defaultCleanupMinutes: fallback, fallbackMinutes: 30 }));
    if (durationMinutes !== undefined && durationMinutes !== null && durationMinutes !== '') {
      const n = Number(durationMinutes);
      if (!Number.isInteger(n) || n < 5 || n > 480) throw new BadRequestException('durationMinutes must be 5–480');
      quote.procedureMinutes = roundUp(n);
      quote.totalMinutes = quote.prepMinutes + quote.procedureMinutes + quote.cleanupMinutes;
    }
    return quote;
  }

  async quote(body: Row) {
    const patientId = body.patientId ? requireUuid(body.patientId, 'patientId') : null;
    const chair = body.chairId ? await this.chairs.get(requireUuid(body.chairId, 'chairId')) : null;
    const set = await this.procedureSet(patientId, body);
    return { ...(await this.quoteFor(set, chair, body.durationMinutes)), procedureCodes: set.codes, planItemIds: set.planItemIds };
  }

  // ─── Free time ────────────────────────────────────────────────────────────

  /** Opening hours of the chairs on a facility-local date, as instants. */
  private async openIntervals(chairIds: string[], date: string, tz: string): Promise<Map<string, Interval[]>> {
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    const hours = await this.core.chairHours(tenantId(), chairIds, weekday, date);
    const out = new Map<string, Interval[]>(chairIds.map((id) => [id, []]));
    for (const h of hours) {
      if (!h.isAvailable) continue;
      out.get(h.chairId)?.push({ start: zonedTime(date, h.startTime, tz), end: zonedTime(date, h.endTime, tz) });
    }
    return out;
  }

  /** Times core says the dentist can start a visit of `minutes` on the date. */
  private async dentistFree(dentistId: string, facility: string, day: Interval, minutes: number, caller: CallerHeaders): Promise<Interval[]> {
    const noon = new Date(day.start + 12 * HOUR).toISOString();
    const res = await this.api.request<unknown>(caller, 'POST', '/scheduling/availability/find-slots', {
      resourceType: 'staff', resourceId: dentistId, startDate: noon, endDate: noon, durationMinutes: minutes, slotInterval: 5, facilityId: facility,
    });
    const slots = (Array.isArray(res) ? res : ((res as { slots?: unknown[] })?.slots ?? [])) as Array<{ startTime: string; endTime: string }>;
    return slots.map((s) => ({ start: new Date(s.startTime).getTime(), end: new Date(s.endTime).getTime() }))
      .filter((s) => Number.isFinite(s.start) && s.end > s.start);
  }

  /**
   * Start times on a date where the dentist is free for the visit and a chair
   * is free for set-up, visit and cleanup. Without `chairId` every active
   * chair of the facility is tried.
   */
  async slots(body: Row, facility: string, caller: CallerHeaders) {
    if (!isDate(body.date)) throw new BadRequestException('date must be YYYY-MM-DD');
    const date = body.date;
    const dentistId = requireUuid(body.dentistId, 'dentistId');
    const patientId = body.patientId ? requireUuid(body.patientId, 'patientId') : null;
    const tz = await this.settings.timezone(tenantId(), facility);
    await this.releaseExpiredHolds(caller);

    let chairs = await this.chairs.list(facility);
    if (body.chairId) chairs = chairs.filter((c) => c.chairId === body.chairId);
    if (body.chairId && !chairs.length) throw new BadRequestException('The chair is not an active chair of this facility');
    const set = await this.procedureSet(patientId, body);
    const baseQuote = await this.quoteFor(set, null, body.durationMinutes);
    const day = zonedDay(date, tz);
    const dentist = await this.dentistFree(dentistId, facility, day, baseQuote.procedureMinutes, caller);
    const open = await this.openIntervals(chairs.map((c) => c.chairId), date, tz);
    const notBefore = Date.now();

    const results = [];
    for (const chair of chairs) {
      const quote = await this.quoteFor(set, chair, body.durationMinutes);
      const busy = await this.core.chairBusy(tenantId(), chair.chairId, new Date(day.start - 6 * HOUR), new Date(day.end + 6 * HOUR));
      const free = subtract(open.get(chair.chairId) ?? [], busy);
      const starts = findStarts({ chairFree: free, dentistFree: dentist, quote, notBefore, limit: 300 });
      results.push({
        chairId: chair.chairId, name: chair.name, code: chair.code, color: chair.color, quote,
        starts: starts.map((t) => new Date(t).toISOString()),
      });
    }
    return { date, timezone: tz, quote: baseQuote, procedureCodes: set.codes, planItemIds: set.planItemIds, chairs: results };
  }

  // ─── Booking ──────────────────────────────────────────────────────────────

  async book(body: Row, facility: string, caller: CallerHeaders) {
    const tid = tenantId();
    const patientId = requireUuid(body.patientId, 'patientId');
    const chairId = requireUuid(body.chairId, 'chairId');
    const dentistId = requireUuid(body.dentistId, 'dentistId');
    const assistantId = body.assistantId ? requireUuid(body.assistantId, 'assistantId') : null;
    if (assistantId === dentistId) throw new BadRequestException('The assistant must be someone other than the dentist');
    const visitType = String(body.visitType ?? 'dental_visit') as VisitType;
    if (!(VISIT_TYPES as readonly string[]).includes(visitType)) throw new BadRequestException(`visitType must be one of ${VISIT_TYPES.join(', ')}`);
    const notes = text(body.notes, 'notes', 1000);
    const assistantName = text(body.assistantName, 'assistantName', 150);
    const start = requireTime(body.startTime, 'startTime');
    if (start.getTime() < Date.now() - 15 * MIN) throw new BadRequestException('startTime is in the past');

    await this.core.getPatient(tid, patientId);
    const chair = await this.chairs.requireActive(chairId, facility);
    const set = await this.procedureSet(patientId, body);
    const quote = await this.quoteFor(set, chair, body.durationMinutes);
    const end = new Date(start.getTime() + quote.procedureMinutes * MIN);
    const prepStart = new Date(start.getTime() - quote.prepMinutes * MIN);
    const cleanupEnd = new Date(end.getTime() + quote.cleanupMinutes * MIN);

    const holdId = body.holdId ? requireUuid(body.holdId, 'holdId') : null;
    const waitlistId = body.waitlistEntryId ? requireUuid(body.waitlistEntryId, 'waitlistEntryId') : null;
    const recallId = body.recallId ? requireUuid(body.recallId, 'recallId') : null;
    const hold = holdId ? await this.usableHold(holdId, chairId, start, end) : null;
    if (waitlistId) await this.requireOpen('waitlist_entries', waitlistId, patientId, ['waiting', 'offered'], 'Waitlist entry');
    if (recallId) await this.requireOpen('recalls', recallId, patientId, ['due'], 'Recall');

    // An emergency hold is a core block on the chair: lift it before booking into it.
    if (hold?.resource_block_id) await this.deleteBlock(hold.resource_block_id as string, caller);
    const restoreHold = async () => {
      if (hold) await this.recreateHoldBlock(hold, caller).catch((e) => this.logger.error(`Could not restore hold ${hold.id}: ${(e as Error).message}`));
    };

    const busy = await this.core.chairBusy(tid, chairId, prepStart, cleanupEnd);
    if (busy.some((b) => overlaps(b, { start: prepStart.getTime(), end: cleanupEnd.getTime() }))) {
      await restoreHold();
      throw new ConflictException('The chair is busy then (another visit, its set-up or cleanup, or a block)');
    }

    let appointment: { id: string };
    try {
      appointment = await this.api.request<{ id: string }>(caller, 'POST', '/scheduling/appointments', {
        patientId, appointmentType: 'dental', facilityId: facility, startTime: start.toISOString(), endTime: end.toISOString(),
        staffId: dentistId, ...(notes ? { notes } : {}),
        ...(assistantId ? { preferredResources: [{ type: 'staff', id: assistantId, role: 'dental_assistant' }] } : {}),
      });
    } catch (err) {
      await restoreHold();
      throw err;
    }

    const undo = async (reason: string) => {
      await this.api.request(caller, 'POST', `/scheduling/appointments/${appointment.id}/cancel`, { reason })
        .catch((e) => this.logger.error(`Could not cancel appointment ${appointment.id} after a failed booking: ${(e as Error).message}`));
      await restoreHold();
    };

    try {
      await this.api.request(caller, 'POST', '/scheduling/appointments/resources', {
        appointmentId: appointment.id, resourceType: 'space', resourceId: chairId, resourceRole: 'dental_chair',
        startTime: start.toISOString(), endTime: end.toISOString(), preparationStart: prepStart.toISOString(), cleanupEnd: cleanupEnd.toISOString(),
      });
    } catch (err) {
      await undo('Dental booking failed: chair not available');
      if (err instanceof HttpException && err.getStatus() === 400) throw new ConflictException((err as Error).message);
      throw err;
    }

    try {
      const core = await this.core.appointment(tid, appointment.id);
      await this.prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(
          `INSERT INTO plugin_dental.appointment_meta (id, tenant_id, appointment_id, patient_id, facility_id, chair_space_id, dentist_staff_id,
             dentist_name, assistant_staff_id, assistant_name, visit_type, procedure_codes, plan_item_ids, prep_minutes, procedure_minutes,
             cleanup_minutes, start_time, end_time, emergency, hold_id, waitlist_entry_id, recall_id, notes, created_by, created_at, updated_at)
           VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid, $7, $8::uuid, $9, $10, $11::text[], $12::uuid[],
             $13, $14, $15, $16, $17, $18, $19::uuid, $20::uuid, $21::uuid, $22, $23::uuid, NOW(), NOW())`,
          tid, appointment.id, patientId, facility, chairId, dentistId, core.staffName, assistantId, assistantName, visitType,
          set.codes, set.planItemIds, quote.prepMinutes, quote.procedureMinutes, quote.cleanupMinutes, start, end,
          visitType === 'dental_emergency' || !!hold, holdId, waitlistId, recallId, notes, userId(),
        );
        if (hold) {
          await tx.$executeRawUnsafe(
            `UPDATE plugin_dental.emergency_holds SET status = 'used', appointment_id = $3::uuid, resource_block_id = NULL, updated_at = NOW()
              WHERE id = $1::uuid AND tenant_id = $2::uuid`, hold.id, tid, appointment.id,
          );
        }
        if (waitlistId) {
          await tx.$executeRawUnsafe(
            `UPDATE plugin_dental.waitlist_entries SET status = 'booked', appointment_id = $3::uuid, updated_at = NOW()
              WHERE id = $1::uuid AND tenant_id = $2::uuid`, waitlistId, tid, appointment.id,
          );
        }
        if (recallId) {
          await tx.$executeRawUnsafe(
            `UPDATE plugin_dental.recalls SET status = 'booked', appointment_id = $3::uuid, updated_at = NOW()
              WHERE id = $1::uuid AND tenant_id = $2::uuid`, recallId, tid, appointment.id,
          );
        }
      });
    } catch (err) {
      await undo('Dental booking failed: could not save the visit');
      throw err;
    }
    return this.get(appointment.id);
  }

  private async requireOpen(table: 'waitlist_entries' | 'recalls', id: string, patientId: string, statuses: string[], label: string) {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ patient_id: string; status: string }>>(
      `SELECT patient_id, status FROM plugin_dental.${table} WHERE id = $1::uuid AND tenant_id = $2::uuid`, id, tenantId(),
    );
    const r = rows[0];
    if (!r || r.patient_id !== patientId) throw new BadRequestException(`${label} not found for this patient`);
    if (!statuses.includes(r.status)) throw new BadRequestException(`${label} is ${r.status}`);
  }

  /** The dental view of a booked appointment: core appointment, chair window and meta. */
  async get(appointmentId: string) {
    const meta = await this.meta(appointmentId);
    const core = await this.core.appointment(tenantId(), appointmentId);
    const chair = await this.chairs.get(meta.chairSpaceId as string).catch(() => null);
    return {
      ...meta,
      status: core.status,
      linkedEncounterId: core.linkedEncounterId,
      chairName: chair?.name ?? null,
      preparationStart: new Date(new Date(meta.startTime as Date).getTime() - Number(meta.prepMinutes) * MIN),
      cleanupEnd: new Date(new Date(meta.endTime as Date).getTime() + Number(meta.cleanupMinutes) * MIN),
      actions: boardActions(core.status),
    };
  }

  private async meta(appointmentId: string): Promise<Row> {
    const rows = await this.prisma.$queryRawUnsafe<Row[]>(
      'SELECT * FROM plugin_dental.appointment_meta WHERE tenant_id = $1::uuid AND appointment_id = $2::uuid', tenantId(), appointmentId,
    );
    if (!rows[0]) throw new NotFoundException('Dental appointment not found');
    return toCamel(rows[0]);
  }

  /** Moves the visit; core shifts every resource (chair buffers included) and checks conflicts. */
  async reschedule(appointmentId: string, body: Row, caller: CallerHeaders) {
    const meta = await this.meta(appointmentId);
    const start = requireTime(body.startTime, 'startTime');
    if (start.getTime() < Date.now() - 15 * MIN) throw new BadRequestException('startTime is in the past');
    const end = new Date(start.getTime() + Number(meta.procedureMinutes) * MIN);
    const reason = text(body.reason, 'reason', 500);
    try {
      await this.api.request(caller, 'PUT', `/scheduling/appointments/${appointmentId}/reschedule`, {
        newStartTime: start.toISOString(), newEndTime: end.toISOString(), ...(reason ? { reason } : {}),
      });
    } catch (err) {
      if (err instanceof HttpException && err.getStatus() === 400 && /not available|conflict/i.test(err.message)) {
        throw new ConflictException(err.message);
      }
      throw err;
    }
    await this.prisma.$executeRawUnsafe(
      `UPDATE plugin_dental.appointment_meta SET start_time = $3, end_time = $4, updated_at = NOW()
        WHERE tenant_id = $1::uuid AND appointment_id = $2::uuid`, tenantId(), appointmentId, start, end,
    );
    return this.get(appointmentId);
  }

  /** Cancels in core; a recall or waitlist entry the visit was booked from opens again. */
  async cancel(appointmentId: string, body: Row, caller: CallerHeaders) {
    const meta = await this.meta(appointmentId);
    const reason = text(body.reason, 'reason', 500);
    await this.api.request(caller, 'POST', `/scheduling/appointments/${appointmentId}/cancel`, reason ? { reason } : {});
    await this.reopenSources(meta);
    return this.get(appointmentId);
  }

  private async reopenSources(meta: Row) {
    if (meta.recallId) {
      await this.prisma.$executeRawUnsafe(
        `UPDATE plugin_dental.recalls SET status = 'due', appointment_id = NULL, updated_at = NOW()
          WHERE id = $1::uuid AND tenant_id = $2::uuid AND status = 'booked' AND appointment_id = $3::uuid`,
        meta.recallId, tenantId(), meta.appointmentId,
      );
    }
    if (meta.waitlistEntryId) {
      await this.prisma.$executeRawUnsafe(
        `UPDATE plugin_dental.waitlist_entries SET status = 'waiting', appointment_id = NULL, updated_at = NOW()
          WHERE id = $1::uuid AND tenant_id = $2::uuid AND status = 'booked' AND appointment_id = $3::uuid`,
        meta.waitlistEntryId, tenantId(), meta.appointmentId,
      );
    }
  }

  /**
   * A board action. `start` opens the dental encounter (when the visit has
   * none) and links it to the appointment; `no_show` reopens the recall or
   * waitlist entry; `complete` closes a recall the visit was booked for.
   */
  async setStatus(appointmentId: string, body: Row, caller: CallerHeaders) {
    const action = String(body.action ?? '') as BoardAction;
    const status = ACTION_STATUS[action];
    if (!status) throw new BadRequestException(`action must be one of ${Object.keys(ACTION_STATUS).join(', ')}`);
    const meta = await this.meta(appointmentId);
    const core = await this.core.appointment(tenantId(), appointmentId);
    if (!boardActions(core.status).includes(action)) throw new BadRequestException(`A ${core.status} visit cannot ${action.replace('_', ' ')}`);
    const reason = text(body.reason, 'reason', 500);

    let encounterId = (core.linkedEncounterId ?? meta.encounterId ?? null) as string | null;
    if (action === 'start' && !encounterId) {
      const enc = await this.api.request<{ id: string }>(caller, 'POST', '/encounters', {
        patientId: meta.patientId, appointmentId, primaryStaffId: meta.dentistStaffId, encounterClass: 'AMB',
        encounterType: meta.visitType, status: 'in-progress', startTime: new Date().toISOString(),
      });
      encounterId = enc.id;
      // Saved before the status call, so a retry reuses this encounter.
      await this.prisma.$executeRawUnsafe(
        'UPDATE plugin_dental.appointment_meta SET encounter_id = $3::uuid, updated_at = NOW() WHERE tenant_id = $1::uuid AND appointment_id = $2::uuid',
        tenantId(), appointmentId, encounterId,
      );
    }
    await this.api.request(caller, 'PATCH', `/scheduling/appointments/${appointmentId}/status`, {
      status, ...(reason ? { reason } : {}), ...(action === 'start' && encounterId ? { linkedEncounterId: encounterId } : {}),
    });
    if (action === 'no_show') await this.reopenSources(meta);
    if (action === 'complete' && meta.recallId) {
      await this.prisma.$executeRawUnsafe(
        `UPDATE plugin_dental.recalls SET status = 'completed', closed_reason = 'Visit completed', updated_at = NOW()
          WHERE id = $1::uuid AND tenant_id = $2::uuid AND status = 'booked'`, meta.recallId, tenantId(),
      );
    }
    return this.get(appointmentId);
  }

  // ─── Board ────────────────────────────────────────────────────────────────

  /** One facility day: chairs with hours, visits with their buffers, blocks and holds. */
  async board(date: string, facility: string, caller: CallerHeaders) {
    if (!isDate(date)) throw new BadRequestException('date must be YYYY-MM-DD');
    const tid = tenantId();
    const tz = await this.settings.timezone(tid, facility);
    await this.releaseExpiredHolds(caller);
    const day = zonedDay(date, tz);
    const chairs = await this.chairs.list(facility);
    const ids = chairs.map((c) => c.chairId);
    const from = new Date(day.start);
    const to = new Date(day.end);
    const [appointments, blocks, open, holds] = await Promise.all([
      this.core.chairAppointments(tid, ids, from, to),
      this.core.chairBlocks(tid, ids, from, to),
      this.openIntervals(ids, date, tz),
      this.prisma.$queryRawUnsafe<Row[]>(
        `SELECT * FROM plugin_dental.emergency_holds WHERE tenant_id = $1::uuid AND facility_id = $2::uuid AND status = 'held'
            AND start_time < $4 AND end_time > $3 ORDER BY start_time`, tid, facility, from, to,
      ),
    ]);
    const metas = appointments.length
      ? await this.prisma.$queryRawUnsafe<Row[]>(
        'SELECT * FROM plugin_dental.appointment_meta WHERE tenant_id = $1::uuid AND appointment_id = ANY($2::uuid[])',
        tid, appointments.map((a) => a.id),
      )
      : [];
    const metaById = new Map(metas.map((m) => [m.appointment_id as string, toCamel(m)]));
    const holdBlocks = new Set(holds.map((h) => h.resource_block_id as string).filter(Boolean));
    return {
      date,
      timezone: tz,
      day: { start: from.toISOString(), end: to.toISOString() },
      chairs: chairs.map((c) => ({
        ...c,
        open: (open.get(c.chairId) ?? []).map((i) => ({ start: new Date(i.start).toISOString(), end: new Date(i.end).toISOString() })),
      })),
      appointments: appointments.map((a) => ({ ...a, meta: metaById.get(a.id) ?? null, actions: boardActions(a.status) })),
      blocks: blocks.filter((b) => !holdBlocks.has(b.id)),
      holds: holds.map((h) => toCamel(h)),
    };
  }

  // ─── Emergency holds ──────────────────────────────────────────────────────

  async holds(facility: string, fromRaw: unknown, toRaw: unknown, caller: CallerHeaders) {
    await this.releaseExpiredHolds(caller);
    const from = fromRaw ? requireTime(fromRaw, 'from') : new Date(Date.now() - 24 * HOUR);
    const to = toRaw ? requireTime(toRaw, 'to') : new Date(Date.now() + 14 * 24 * HOUR);
    const rows = await this.prisma.$queryRawUnsafe<Row[]>(
      `SELECT * FROM plugin_dental.emergency_holds WHERE tenant_id = $1::uuid AND facility_id = $2::uuid
          AND start_time < $4 AND end_time > $3 ORDER BY start_time LIMIT 500`, tenantId(), facility, from, to,
    );
    return rows.map((r) => toCamel(r));
  }

  /** Keeps chair time free for emergencies: an approved core block, released `release_minutes` before it starts. */
  async createHold(body: Row, facility: string, caller: CallerHeaders) {
    const chairId = requireUuid(body.chairId, 'chairId');
    await this.chairs.requireActive(chairId, facility);
    const dentistId = body.dentistId ? requireUuid(body.dentistId, 'dentistId') : null;
    const start = requireTime(body.startTime, 'startTime');
    const end = requireTime(body.endTime, 'endTime');
    if (end <= start) throw new BadRequestException('endTime must be after startTime');
    if (end.getTime() - start.getTime() > 8 * HOUR) throw new BadRequestException('A hold is at most 8 hours');
    if (end.getTime() <= Date.now()) throw new BadRequestException('The hold is in the past');
    const notes = text(body.notes, 'notes', 500);
    const releaseAt = new Date(holdReleaseAt(start.getTime(), await this.settings.holdReleaseMinutes(tenantId(), facility)));
    const block = await this.createBlock(chairId, facility, 'emergency', start, end, notes ?? 'Dental emergency hold', caller);
    try {
      const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
        `INSERT INTO plugin_dental.emergency_holds (id, tenant_id, facility_id, chair_space_id, dentist_staff_id, start_time, end_time, release_at,
           resource_block_id, status, notes, created_by, created_at, updated_at)
         VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7, $8::uuid, 'held', $9, $10::uuid, NOW(), NOW()) RETURNING id`,
        tenantId(), facility, chairId, dentistId, start, end, releaseAt, block.id, notes, userId(),
      );
      return this.hold(rows[0]!.id);
    } catch (err) {
      await this.deleteBlock(block.id, caller).catch(() => undefined);
      throw err;
    }
  }

  /** Frees a hold now (status `released`). */
  async releaseHold(id: string, caller: CallerHeaders) {
    const hold = await this.hold(id);
    if (hold.status !== 'held') throw new BadRequestException(`The hold is already ${hold.status}`);
    if (hold.resourceBlockId) await this.deleteBlock(hold.resourceBlockId as string, caller);
    await this.prisma.$executeRawUnsafe(
      "UPDATE plugin_dental.emergency_holds SET status = 'released', resource_block_id = NULL, updated_at = NOW() WHERE id = $1::uuid AND tenant_id = $2::uuid",
      id, tenantId(),
    );
    return this.hold(id);
  }

  private async hold(id: string): Promise<Row> {
    const rows = await this.prisma.$queryRawUnsafe<Row[]>(
      'SELECT * FROM plugin_dental.emergency_holds WHERE id = $1::uuid AND tenant_id = $2::uuid', id, tenantId(),
    );
    if (!rows[0]) throw new NotFoundException('Emergency hold not found');
    return toCamel(rows[0]);
  }

  /** A held hold on this chair that covers the visit. */
  private async usableHold(id: string, chairId: string, start: Date, end: Date): Promise<Row> {
    const rows = await this.prisma.$queryRawUnsafe<Row[]>(
      'SELECT * FROM plugin_dental.emergency_holds WHERE id = $1::uuid AND tenant_id = $2::uuid', id, tenantId(),
    );
    const h = rows[0];
    if (!h) throw new BadRequestException('Emergency hold not found');
    if (h.status !== 'held') throw new BadRequestException(`The hold is ${h.status}`);
    if (h.chair_space_id !== chairId) throw new BadRequestException('The hold is on another chair');
    if (!overlaps({ start: new Date(h.start_time as Date).getTime(), end: new Date(h.end_time as Date).getTime() }, { start: start.getTime(), end: end.getTime() })) {
      throw new BadRequestException('The visit is outside the hold');
    }
    return h;
  }

  private async recreateHoldBlock(hold: Row, caller: CallerHeaders) {
    const block = await this.createBlock(
      hold.chair_space_id as string, hold.facility_id as string, 'emergency', hold.start_time as Date, hold.end_time as Date,
      (hold.notes as string | null) ?? 'Dental emergency hold', caller,
    );
    await this.prisma.$executeRawUnsafe(
      'UPDATE plugin_dental.emergency_holds SET resource_block_id = $3::uuid, updated_at = NOW() WHERE id = $1::uuid AND tenant_id = $2::uuid',
      hold.id, tenantId(), block.id,
    );
  }

  /**
   * Releases holds whose release time has passed. Runs when the board, slots
   * or holds are read, with the reader's token: it needs schedule.delete, and
   * is skipped quietly for readers without it.
   */
  async releaseExpiredHolds(caller: CallerHeaders): Promise<void> {
    const due = await this.prisma.$queryRawUnsafe<Array<{ id: string; resource_block_id: string | null }>>(
      `SELECT id, resource_block_id FROM plugin_dental.emergency_holds
        WHERE tenant_id = $1::uuid AND status = 'held' AND release_at <= NOW() ORDER BY release_at LIMIT 20`, tenantId(),
    );
    for (const h of due) {
      try {
        if (h.resource_block_id) await this.deleteBlock(h.resource_block_id, caller);
        await this.prisma.$executeRawUnsafe(
          "UPDATE plugin_dental.emergency_holds SET status = 'released', resource_block_id = NULL, updated_at = NOW() WHERE id = $1::uuid AND tenant_id = $2::uuid",
          h.id, tenantId(),
        );
      } catch (err) {
        this.logger.debug(`Hold ${h.id} not released now: ${(err as Error).message}`);
        return;
      }
    }
  }

  // ─── Chair blocks ─────────────────────────────────────────────────────────

  /** A maintenance (or other) block on a chair, approved straight away. */
  async createChairBlock(chairId: string, body: Row, caller: CallerHeaders) {
    const chair = await this.chairs.get(chairId);
    const start = requireTime(body.startTime, 'startTime');
    const end = requireTime(body.endTime, 'endTime');
    if (end <= start) throw new BadRequestException('endTime must be after startTime');
    if (end.getTime() - start.getTime() > 31 * 24 * HOUR) throw new BadRequestException('A block is at most 31 days');
    const blockType = String(body.blockType ?? 'maintenance');
    if (!['maintenance', 'special_event'].includes(blockType)) throw new BadRequestException('blockType must be maintenance or special_event');
    const reason = text(body.reason, 'reason', 500);
    return this.createBlock(chairId, chair.facilityId, blockType, start, end, reason ?? 'Chair maintenance', caller);
  }

  async deleteChairBlock(chairId: string, blockId: string, caller: CallerHeaders) {
    const block = await this.core.resourceBlock(tenantId(), blockId);
    if (!block || block.resourceType !== 'space' || block.resourceId !== chairId) throw new NotFoundException('Block not found on this chair');
    const held = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      "SELECT id FROM plugin_dental.emergency_holds WHERE tenant_id = $1::uuid AND resource_block_id = $2::uuid AND status = 'held'", tenantId(), blockId,
    );
    if (held.length) throw new BadRequestException('This block is an emergency hold: release the hold instead');
    await this.deleteBlock(blockId, caller);
    return { id: blockId, deleted: true };
  }

  private async createBlock(chairId: string, facility: string, blockType: string, start: Date, end: Date, reason: string, caller: CallerHeaders) {
    const block = await this.api.request<{ id: string; approvalStatus?: string }>(caller, 'POST', '/scheduling/resource-blocks', {
      resourceType: 'space', resourceId: chairId, facilityId: facility, blockType,
      startDatetime: new Date(start).toISOString(), endDatetime: new Date(end).toISOString(), isAvailable: false, reason,
    });
    if (block.approvalStatus !== 'approved') {
      try {
        await this.api.request(caller, 'POST', `/scheduling/resource-blocks/${block.id}/approve`, {});
      } catch (err) {
        await this.deleteBlock(block.id, caller).catch(() => undefined);
        throw err;
      }
    }
    return { ...block, approvalStatus: 'approved' };
  }

  /** Deletes a core block; one that is already gone counts as deleted. */
  private async deleteBlock(blockId: string, caller: CallerHeaders) {
    try {
      await this.api.request(caller, 'DELETE', `/scheduling/resource-blocks/${blockId}`);
    } catch (err) {
      if (err instanceof HttpException && err.getStatus() === 404) return;
      throw err;
    }
  }

  // ─── Patient ──────────────────────────────────────────────────────────────

  /** The patient's dental visits, newest first, with their current core status. */
  async patientVisits(patientId: string) {
    await this.core.getPatient(tenantId(), patientId);
    const rows = await this.prisma.$queryRawUnsafe<Row[]>(
      `SELECT m.*, c.name AS chair_name FROM plugin_dental.appointment_meta m
         LEFT JOIN plugin_dental.chair_configs c ON c.space_id = m.chair_space_id AND c.tenant_id = m.tenant_id
        WHERE m.tenant_id = $1::uuid AND m.patient_id = $2::uuid ORDER BY m.start_time DESC LIMIT 200`, tenantId(), patientId,
    );
    const statuses = await this.core.appointmentStatuses(tenantId(), rows.map((r) => r.appointment_id as string));
    return rows.map((r) => {
      const status = statuses.get(r.appointment_id as string) ?? 'unknown';
      return { ...toCamel(r), status, actions: boardActions(status) };
    });
  }
}
