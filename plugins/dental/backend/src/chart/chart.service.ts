import { randomUUID } from 'crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@zeal/database-clinical';
import { CoreQueries } from '../common/core-queries';
import { DentalSettings } from '../common/dental-settings';
import { requireUuid, rule, tenantId, userId } from '../common/request';
import { isUuid, toCamel } from '../common/sql';
import { assertFdi } from '../rules/tooth-numbering';
import { isToothStatus, resolveDentition, type ToothStatus } from '../rules/dentition';
import {
  diffChart, foldChart, validateBridge, validateChartEntry,
  type ChartEntryLike, type EntryStatus, type ToothState,
} from '../rules/tooth-state';

export interface ChartEntry extends ChartEntryLike {
  patientId: string;
  encounterId: string | null;
  procedureId: string | null;
  bridgeGroupId: string | null;
  notes: string | null;
  recordedBy: string | null;
  resolvedBy: string | null;
  resolutionReason: string | null;
}

const ENTRY_COLUMNS = `id, patient_id, encounter_id, procedure_id, tooth, code, surfaces, bridge_group_id, status, notes,
  recorded_at, recorded_by, resolved_at, resolved_by, resolution_reason`;

/** Accept a recorded time up to 5 minutes ahead of the server clock (device clock drift). */
const FUTURE_TOLERANCE_MS = 5 * 60_000;

function parseWhen(v: unknown, name: string): Date | null {
  if (v === undefined || v === null || v === '') return null;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) throw new BadRequestException(`${name} must be an ISO date-time`);
  return d;
}

@Injectable()
export class ChartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreQueries,
    private readonly settings: DentalSettings,
  ) {}

  private async entries(patientId: string, tooth?: number): Promise<ChartEntry[]> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${ENTRY_COLUMNS} FROM plugin_dental.chart_entries
        WHERE tenant_id = $1::uuid AND patient_id = $2::uuid ${tooth ? 'AND tooth = $3' : ''}
        ORDER BY recorded_at, created_at`,
      ...(tooth ? [tenantId(), patientId, tooth] : [tenantId(), patientId]),
    );
    return rows.map((r) => toCamel<ChartEntry>(r));
  }

  private async toothStatuses(patientId: string): Promise<Array<{ tooth: number; status: ToothStatus }>> {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ tooth: number; status: ToothStatus }>>(
      `SELECT tooth, status FROM plugin_dental.tooth_statuses WHERE tenant_id = $1::uuid AND patient_id = $2::uuid ORDER BY tooth`,
      tenantId(), patientId,
    );
    return rows;
  }

  /** The chart at `asOf` (default now): dentition layout, per-tooth state and the entries behind it. */
  async getChart(patientId: string, asOfRaw: string | undefined, facilityId: string | null) {
    const patient = await this.core.getPatient(tenantId(), patientId);
    const asOf = parseWhen(asOfRaw, 'asOf') ?? new Date();
    const [entries, statuses, numbering] = await Promise.all([
      this.entries(patientId), this.toothStatuses(patientId), this.settings.defaultNumbering(tenantId(), facilityId),
    ]);
    const ageYears = CoreQueries.ageYears(patient.dateOfBirth, asOf);
    const folded = foldChart(entries, asOf);
    const activeIds = new Set([...folded.values()].flatMap((t) => t.entryIds));
    return {
      patient: { id: patient.id, mrn: patient.mrn, displayName: patient.displayName, ageYears },
      asOf: asOf.toISOString(),
      dentition: resolveDentition(ageYears, statuses),
      toothStatuses: statuses,
      teeth: [...folded.values()].sort((a, b) => a.tooth - b.tooth),
      entries: entries.filter((e) => activeIds.has(e.id)),
      settings: { defaultNumbering: numbering },
    };
  }

  /** Every entry for a tooth (or the whole mouth), newest first, including resolved and entered-in-error. */
  async history(patientId: string, toothRaw?: string) {
    await this.core.getPatient(tenantId(), patientId);
    const tooth = toothRaw ? rule(() => assertFdi(toothRaw)) : undefined;
    return (await this.entries(patientId, tooth)).reverse();
  }

  /**
   * Adds one or more findings atomically. Bridge parts in one request share a
   * new bridge group. `recordedAt` may back-date a finding (e.g. existing work
   * from an old chart); it cannot be in the future.
   */
  async addEntries(
    patientId: string,
    body: { encounterId?: string; entries?: Array<Record<string, unknown>> },
  ): Promise<ChartEntry[]> {
    await this.core.getPatient(tenantId(), patientId);
    const list = Array.isArray(body?.entries) ? body.entries : [];
    if (!list.length) throw new BadRequestException('entries must be a non-empty array');
    if (list.length > 64) throw new BadRequestException('At most 64 entries per request');
    const encounterId = body.encounterId ? requireUuid(body.encounterId, 'encounterId') : null;
    if (encounterId) await this.core.assertEncounterOfPatient(tenantId(), patientId, encounterId);

    const now = Date.now();
    const validated = list.map((raw) => {
      const v = rule(() => validateChartEntry({ tooth: raw.tooth, code: raw.code, surfaces: raw.surfaces }));
      const recordedAt = parseWhen(raw.recordedAt, 'recordedAt') ?? new Date(now);
      if (recordedAt.getTime() > now + FUTURE_TOLERANCE_MS) throw new BadRequestException('recordedAt cannot be in the future');
      const notes = raw.notes ? String(raw.notes).trim().slice(0, 2000) || null : null;
      return { ...v, recordedAt, notes };
    });
    rule(() => validateBridge(validated));
    const bridgeGroup = validated.some((v) => v.code.startsWith('bridge_')) ? randomUUID() : null;

    const ids = await this.prisma.$transaction((tx) =>
      ChartService.insertEntries(tx, { patientId, encounterId, procedureId: null, bridgeGroupId: bridgeGroup, entries: validated }));
    const all = await this.entries(patientId);
    return all.filter((e) => ids.includes(e.id));
  }

  /** Findings present now on the patient's chart. */
  async presentEntries(patientId: string): Promise<ChartEntry[]> {
    return (await this.entries(patientId)).filter((e) => e.status === 'present');
  }

  /**
   * Inserts validated findings inside the caller's transaction (used by chart
   * entry and by procedure completion). Bridge parts get `bridgeGroupId`.
   */
  static async insertEntries(
    tx: { $queryRawUnsafe: PrismaService['$queryRawUnsafe'] },
    args: {
      patientId: string; encounterId: string | null; procedureId: string | null; bridgeGroupId: string | null;
      entries: Array<{ tooth: number; code: string; surfaces: string; notes: string | null; recordedAt: Date }>;
    },
  ): Promise<string[]> {
    const out: string[] = [];
    for (const v of args.entries) {
      const rows = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        `INSERT INTO plugin_dental.chart_entries
           (id, tenant_id, patient_id, encounter_id, procedure_id, tooth, code, surfaces, bridge_group_id, status, notes,
            recorded_at, recorded_by, created_at, updated_at)
         VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7, $8::uuid, 'present', $9, $10, $11::uuid, NOW(), NOW())
         RETURNING id`,
        tenantId(), args.patientId, args.encounterId, args.procedureId, v.tooth, v.code, v.surfaces,
        v.code.startsWith('bridge_') ? args.bridgeGroupId : null, v.notes, v.recordedAt, userId(),
      );
      out.push(rows[0]!.id);
    }
    return out;
  }

  /** Resolves present findings inside the caller's transaction (e.g. caries treated by a filling). */
  static async resolveEntries(
    tx: { $executeRawUnsafe: PrismaService['$executeRawUnsafe'] },
    patientId: string, ids: readonly string[], reason: string,
  ): Promise<void> {
    if (!ids.length) return;
    await tx.$executeRawUnsafe(
      `UPDATE plugin_dental.chart_entries
          SET status = 'resolved', resolved_at = NOW(), resolved_by = $3::uuid, resolution_reason = $4, updated_at = NOW()
        WHERE tenant_id = $1::uuid AND patient_id = $2::uuid AND status = 'present' AND id = ANY($5::uuid[])`,
      tenantId(), patientId, userId(), reason, ids as string[],
    );
  }

  private async entry(id: string): Promise<ChartEntry> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${ENTRY_COLUMNS} FROM plugin_dental.chart_entries WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      id, tenantId(),
    );
    if (!rows[0]) throw new NotFoundException('Chart entry not found');
    return toCamel<ChartEntry>(rows[0]);
  }

  /**
   * Ends a present entry: `resolved` (no longer true, e.g. caries restored) or
   * `entered_in_error` (it never was). Bridge parts change together.
   */
  async close(id: string, status: Exclude<EntryStatus, 'present'>, reasonRaw: unknown): Promise<ChartEntry> {
    const current = await this.entry(id);
    if (current.status !== 'present') throw new BadRequestException(`Entry is already ${current.status.replace(/_/g, ' ')}`);
    const reason = reasonRaw ? String(reasonRaw).trim().slice(0, 1000) : '';
    if (status === 'entered_in_error' && !reason) throw new BadRequestException('A reason is required to mark an entry as entered in error');
    const where = current.bridgeGroupId
      ? `bridge_group_id = $3::uuid AND status = 'present'`
      : 'id = $3::uuid';
    await this.prisma.$executeRawUnsafe(
      `UPDATE plugin_dental.chart_entries
          SET status = $4, resolved_at = NOW(), resolved_by = $5::uuid, resolution_reason = $6, updated_at = NOW()
        WHERE tenant_id = $1::uuid AND patient_id = $2::uuid AND ${where}`,
      tenantId(), current.patientId, current.bridgeGroupId ?? id, status, userId(), reason || null,
    );
    return this.entry(id);
  }

  async setToothStatus(patientId: string, toothRaw: string, statusRaw: unknown) {
    await this.core.getPatient(tenantId(), patientId);
    const tooth = rule(() => assertFdi(toothRaw));
    if (statusRaw === null || statusRaw === '' || statusRaw === undefined) {
      await this.prisma.$executeRawUnsafe(
        'DELETE FROM plugin_dental.tooth_statuses WHERE tenant_id = $1::uuid AND patient_id = $2::uuid AND tooth = $3',
        tenantId(), patientId, tooth,
      );
    } else {
      if (!isToothStatus(statusRaw)) throw new BadRequestException('status must be erupted, unerupted, exfoliated or congenitally_missing (or null to clear)');
      await this.prisma.$executeRawUnsafe(
        `INSERT INTO plugin_dental.tooth_statuses (id, tenant_id, patient_id, tooth, status, updated_by, updated_at)
         VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3, $4, $5::uuid, NOW())
         ON CONFLICT (tenant_id, patient_id, tooth) DO UPDATE SET status = EXCLUDED.status, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        tenantId(), patientId, tooth, statusRaw, userId(),
      );
    }
    return this.toothStatuses(patientId);
  }

  async createSnapshot(patientId: string, body: { label?: string; encounterId?: string }) {
    await this.core.getPatient(tenantId(), patientId);
    const encounterId = body?.encounterId ? requireUuid(body.encounterId, 'encounterId') : null;
    if (encounterId) await this.core.assertEncounterOfPatient(tenantId(), patientId, encounterId);
    const label = (body?.label ?? '').trim().slice(0, 200) || `Chart ${new Date().toISOString().slice(0, 10)}`;
    const state = [...foldChart(await this.entries(patientId)).values()];
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `INSERT INTO plugin_dental.chart_snapshots (id, tenant_id, patient_id, encounter_id, label, taken_at, taken_by, state)
       VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4, NOW(), $5::uuid, $6::jsonb)
       RETURNING id, patient_id, encounter_id, label, taken_at, taken_by`,
      tenantId(), patientId, encounterId, label, userId(), JSON.stringify(state),
    );
    return toCamel(rows[0]!);
  }

  async listSnapshots(patientId: string) {
    await this.core.getPatient(tenantId(), patientId);
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT id, patient_id, encounter_id, label, taken_at, taken_by FROM plugin_dental.chart_snapshots
        WHERE tenant_id = $1::uuid AND patient_id = $2::uuid ORDER BY taken_at DESC LIMIT 200`,
      tenantId(), patientId,
    );
    return rows.map((r) => toCamel(r));
  }

  /** A side of a comparison: a snapshot id, an ISO date-time, or `now`. */
  private async stateAt(patientId: string, ref: string | undefined, entries: ChartEntry[]) {
    if (!ref || ref === 'now') return { label: 'Now', at: new Date().toISOString(), teeth: foldChart(entries) };
    if (isUuid(ref)) {
      const rows = await this.prisma.$queryRawUnsafe<Array<{ label: string; taken_at: Date; state: ToothState[] }>>(
        `SELECT label, taken_at, state FROM plugin_dental.chart_snapshots
          WHERE id = $1::uuid AND tenant_id = $2::uuid AND patient_id = $3::uuid`,
        ref, tenantId(), patientId,
      );
      if (!rows[0]) throw new NotFoundException('Snapshot not found');
      return { label: rows[0].label, at: new Date(rows[0].taken_at).toISOString(), teeth: new Map(rows[0].state.map((t) => [t.tooth, t])) };
    }
    const at = parseWhen(ref, 'from/to')!;
    return { label: at.toISOString().slice(0, 10), at: at.toISOString(), teeth: foldChart(entries, at) };
  }

  async compare(patientId: string, from: string | undefined, to: string | undefined) {
    await this.core.getPatient(tenantId(), patientId);
    if (!from) throw new BadRequestException('from is required (snapshot id or ISO date-time)');
    const entries = await this.entries(patientId);
    const [a, b] = await Promise.all([this.stateAt(patientId, from, entries), this.stateAt(patientId, to, entries)]);
    return {
      from: { label: a.label, at: a.at },
      to: { label: b.label, at: b.at },
      changes: diffChart(a.teeth, b.teeth),
    };
  }
}
