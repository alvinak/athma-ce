import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@zeal/database-clinical';
import { CoreQueries } from '../common/core-queries';
import { DentalSettings } from '../common/dental-settings';
import { requireUuid, rule, tenantId, userId } from '../common/request';
import { toCamel } from '../common/sql';
import { foldChart, type ChartEntryLike } from '../rules/tooth-state';
import { isPrimary } from '../rules/tooth-numbering';
import {
  comparePerio, summarizePerio, validateSite, validateToothRecord,
  type PerioSummary, type SiteRecord, type ToothRecordInput,
} from '../rules/perio';

export interface PerioExamRow {
  id: string;
  patientId: string;
  encounterId: string | null;
  examDate: Date;
  status: 'draft' | 'final';
  examinerId: string | null;
  notes: string | null;
  summary: PerioSummary & { pocketAlertMm?: number };
  finalizedAt: Date | null;
  finalizedBy: string | null;
}

const EXAM_COLUMNS = 'id, patient_id, encounter_id, exam_date, status, examiner_id, notes, summary, finalized_at, finalized_by';

@Injectable()
export class PerioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreQueries,
    private readonly settings: DentalSettings,
  ) {}

  private async exam(id: string): Promise<PerioExamRow> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${EXAM_COLUMNS} FROM plugin_dental.perio_exams WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      id, tenantId(),
    );
    if (!rows[0]) throw new NotFoundException('Perio exam not found');
    return toCamel<PerioExamRow>(rows[0]);
  }

  private async draft(id: string): Promise<PerioExamRow> {
    const exam = await this.exam(id);
    if (exam.status !== 'draft') throw new BadRequestException('This perio exam is final and cannot be changed');
    return exam;
  }

  private async sites(examId: string): Promise<SiteRecord[]> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT tooth, site, probing_depth, gingival_margin, cal, bleeding, suppuration, plaque
         FROM plugin_dental.perio_sites WHERE exam_id = $1::uuid AND tenant_id = $2::uuid ORDER BY tooth, site`,
      examId, tenantId(),
    );
    return rows.map((r) => toCamel<SiteRecord>(r));
  }

  private async teeth(examId: string): Promise<ToothRecordInput[]> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT tooth, missing, mobility, furcation FROM plugin_dental.perio_teeth
        WHERE exam_id = $1::uuid AND tenant_id = $2::uuid ORDER BY tooth`,
      examId, tenantId(),
    );
    return rows.map((r) => toCamel<ToothRecordInput>(r));
  }

  /** Recomputes and stores the exam summary; returns it. */
  private async refreshSummary(examId: string, facility: string | null): Promise<PerioSummary> {
    const threshold = await this.settings.pocketAlertMm(tenantId(), facility);
    const summary = { ...summarizePerio(await this.sites(examId), await this.teeth(examId), threshold), pocketAlertMm: threshold };
    await this.prisma.$executeRawUnsafe(
      'UPDATE plugin_dental.perio_exams SET summary = $3::jsonb, updated_at = NOW() WHERE id = $1::uuid AND tenant_id = $2::uuid',
      examId, tenantId(), JSON.stringify(summary),
    );
    return summary;
  }

  /**
   * Starts a draft exam. Teeth that are missing, or replaced by a pontic, on
   * the current chart are pre-marked missing so the probing path skips them.
   */
  async create(patientId: string, body: { encounterId?: string; examDate?: string; notes?: string }, facility: string | null) {
    await this.core.getPatient(tenantId(), patientId);
    const encounterId = body?.encounterId ? requireUuid(body.encounterId, 'encounterId') : null;
    if (encounterId) await this.core.assertEncounterOfPatient(tenantId(), patientId, encounterId);
    const examDate = body?.examDate ? new Date(body.examDate) : new Date();
    if (Number.isNaN(examDate.getTime())) throw new BadRequestException('examDate must be an ISO date-time');

    const chartRows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT id, tooth, code, surfaces, status, recorded_at, resolved_at FROM plugin_dental.chart_entries
        WHERE tenant_id = $1::uuid AND patient_id = $2::uuid`,
      tenantId(), patientId,
    );
    const chart = foldChart(chartRows.map((r) => toCamel<ChartEntryLike>(r)), examDate);
    const missing = [...chart.values()]
      .filter((t) => !isPrimary(t.tooth) && (t.presence === 'missing' || t.presence === 'pontic'))
      .map((t) => t.tooth);

    const id = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        `INSERT INTO plugin_dental.perio_exams (id, tenant_id, patient_id, encounter_id, exam_date, status, examiner_id, notes, summary, created_at, updated_at)
         VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4, 'draft', $5::uuid, $6, '{}'::jsonb, NOW(), NOW()) RETURNING id`,
        tenantId(), patientId, encounterId, examDate, userId(), body?.notes?.trim() || null,
      );
      const examId = rows[0]!.id;
      for (const tooth of missing) {
        await tx.$executeRawUnsafe(
          `INSERT INTO plugin_dental.perio_teeth (id, tenant_id, exam_id, tooth, missing, furcation)
           VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3, true, '{}'::jsonb)`,
          tenantId(), examId, tooth,
        );
      }
      return examId;
    });
    await this.refreshSummary(id, facility);
    return this.get(id);
  }

  async list(patientId: string) {
    await this.core.getPatient(tenantId(), patientId);
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${EXAM_COLUMNS} FROM plugin_dental.perio_exams
        WHERE tenant_id = $1::uuid AND patient_id = $2::uuid ORDER BY exam_date DESC LIMIT 200`,
      tenantId(), patientId,
    );
    return rows.map((r) => toCamel<PerioExamRow>(r));
  }

  async get(id: string) {
    const exam = await this.exam(id);
    const [sites, teeth] = await Promise.all([this.sites(id), this.teeth(id)]);
    return { ...exam, sites, teeth };
  }

  async update(id: string, body: { examDate?: string; notes?: string | null }) {
    const exam = await this.draft(id);
    const examDate = body?.examDate ? new Date(body.examDate) : exam.examDate;
    if (Number.isNaN(new Date(examDate).getTime())) throw new BadRequestException('examDate must be an ISO date-time');
    const notes = body?.notes === undefined ? exam.notes : (body.notes?.trim() || null);
    await this.prisma.$executeRawUnsafe(
      'UPDATE plugin_dental.perio_exams SET exam_date = $3, notes = $4, updated_at = NOW() WHERE id = $1::uuid AND tenant_id = $2::uuid',
      id, tenantId(), examDate, notes,
    );
    return this.get(id);
  }

  /** Upserts site measurements (any number, e.g. one quadrant at a time). CAL is calculated here. */
  async saveSites(id: string, body: { sites?: Array<Record<string, unknown>> }, facility: string | null) {
    await this.draft(id);
    const list = Array.isArray(body?.sites) ? body.sites : [];
    if (!list.length) throw new BadRequestException('sites must be a non-empty array');
    if (list.length > 192) throw new BadRequestException('At most 192 sites (32 teeth × 6) per request');
    const sites = list.map((s) => rule(() => validateSite(s)));
    await this.prisma.$transaction(async (tx) => {
      for (const s of sites) {
        await tx.$executeRawUnsafe(
          `INSERT INTO plugin_dental.perio_sites
             (id, tenant_id, exam_id, tooth, site, probing_depth, gingival_margin, cal, bleeding, suppuration, plaque)
           VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (exam_id, tooth, site) DO UPDATE SET probing_depth = EXCLUDED.probing_depth,
             gingival_margin = EXCLUDED.gingival_margin, cal = EXCLUDED.cal, bleeding = EXCLUDED.bleeding,
             suppuration = EXCLUDED.suppuration, plaque = EXCLUDED.plaque`,
          tenantId(), id, s.tooth, s.site, s.probingDepth, s.gingivalMargin, s.cal, s.bleeding, s.suppuration, s.plaque,
        );
      }
    });
    const summary = await this.refreshSummary(id, facility);
    return { saved: sites.length, summary };
  }

  async saveTeeth(id: string, body: { teeth?: Array<Record<string, unknown>> }, facility: string | null) {
    await this.draft(id);
    const list = Array.isArray(body?.teeth) ? body.teeth : [];
    if (!list.length) throw new BadRequestException('teeth must be a non-empty array');
    if (list.length > 32) throw new BadRequestException('At most 32 teeth per request');
    const teeth = list.map((t) => rule(() => validateToothRecord(t)));
    await this.prisma.$transaction(async (tx) => {
      for (const t of teeth) {
        await tx.$executeRawUnsafe(
          `INSERT INTO plugin_dental.perio_teeth (id, tenant_id, exam_id, tooth, missing, mobility, furcation)
           VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3, $4, $5, $6::jsonb)
           ON CONFLICT (exam_id, tooth) DO UPDATE SET missing = EXCLUDED.missing, mobility = EXCLUDED.mobility, furcation = EXCLUDED.furcation`,
          tenantId(), id, t.tooth, t.missing, t.mobility, JSON.stringify(t.furcation),
        );
      }
    });
    const summary = await this.refreshSummary(id, facility);
    return { saved: teeth.length, summary };
  }

  async finalize(id: string, facility: string | null) {
    await this.draft(id);
    if ((await this.sites(id)).every((s) => s.probingDepth === null)) {
      throw new BadRequestException('Record at least one probing depth before finalising');
    }
    await this.refreshSummary(id, facility);
    await this.prisma.$executeRawUnsafe(
      `UPDATE plugin_dental.perio_exams SET status = 'final', finalized_at = NOW(), finalized_by = $3::uuid, updated_at = NOW()
        WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      id, tenantId(), userId(),
    );
    return this.get(id);
  }

  /** Deletes a draft (e.g. started on the wrong patient). Final exams are kept. */
  async remove(id: string) {
    await this.draft(id);
    await this.prisma.$executeRawUnsafe('DELETE FROM plugin_dental.perio_exams WHERE id = $1::uuid AND tenant_id = $2::uuid', id, tenantId());
    return { deleted: true };
  }

  async compare(patientId: string, fromId: string, toId: string) {
    const [a, b] = await Promise.all([this.get(fromId), this.get(toId)]);
    if (a.patientId !== patientId || b.patientId !== patientId) throw new BadRequestException('Both exams must belong to this patient');
    return {
      from: { id: a.id, examDate: a.examDate, status: a.status, summary: a.summary },
      to: { id: b.id, examDate: b.examDate, status: b.status, summary: b.summary },
      ...comparePerio(a.sites, b.sites),
    };
  }
}
