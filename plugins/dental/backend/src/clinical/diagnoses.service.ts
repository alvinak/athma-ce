import { BadRequestException, HttpException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@zeal/database-clinical';
import { CoreApiClient, type CallerHeaders } from '../common/core-api.client';
import { CoreQueries } from '../common/core-queries';
import { requireUuid, rule, tenantId, userId } from '../common/request';
import { toCamel } from '../common/sql';
import { assertFdi } from '../rules/tooth-numbering';
import { ICD_VERSION, validateDiagnosis } from '../rules/diagnoses';

export interface DentalDiagnosis {
  id: string;
  patientId: string;
  encounterId: string;
  encounterDiagnosisId: string | null;
  icdCode: string;
  label: string;
  diagnosisType: string;
  teeth: number[];
  status: 'active' | 'resolved' | 'entered_in_error';
  notes: string | null;
  statusReason: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

const COLUMNS = `id, patient_id, encounter_id, encounter_diagnosis_id, icd_code, label, diagnosis_type, teeth, status, notes,
  status_reason, created_by, created_at, updated_at`;

/** Encounter states that no longer accept new clinical records. */
export const CLOSED_ENCOUNTER = new Set(['cancelled', 'entered-in-error']);

/**
 * Dental diagnoses. The diagnosis is created in core (POST /diagnoses, so it
 * shows on the encounter, in coding and in reports); the plugin row adds the
 * teeth and its own status.
 */
@Injectable()
export class DiagnosesService {
  private readonly logger = new Logger('DentalDiagnoses');

  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreQueries,
    private readonly api: CoreApiClient,
  ) {}

  async list(patientId: string, q: { encounterId?: string; tooth?: string; status?: string }): Promise<DentalDiagnosis[]> {
    await this.core.getPatient(tenantId(), patientId);
    const params: unknown[] = [tenantId(), patientId];
    const where = ['tenant_id = $1::uuid', 'patient_id = $2::uuid'];
    if (q.encounterId) { params.push(requireUuid(q.encounterId, 'encounterId')); where.push(`encounter_id = $${params.length}::uuid`); }
    if (q.tooth) { params.push(rule(() => assertFdi(q.tooth))); where.push(`$${params.length} = ANY(teeth)`); }
    if (q.status) {
      if (!['active', 'resolved', 'entered_in_error'].includes(q.status)) throw new BadRequestException('status must be active, resolved or entered_in_error');
      params.push(q.status); where.push(`status = $${params.length}`);
    } else {
      where.push(`status <> 'entered_in_error'`);
    }
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${COLUMNS} FROM plugin_dental.diagnoses WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT 500`,
      ...params,
    );
    return rows.map((r) => toCamel<DentalDiagnosis>(r));
  }

  async get(id: string): Promise<DentalDiagnosis> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${COLUMNS} FROM plugin_dental.diagnoses WHERE id = $1::uuid AND tenant_id = $2::uuid`, id, tenantId(),
    );
    if (!rows[0]) throw new NotFoundException('Diagnosis not found');
    return toCamel<DentalDiagnosis>(rows[0]);
  }

  async create(patientId: string, body: Record<string, unknown>, caller: CallerHeaders): Promise<DentalDiagnosis> {
    await this.core.getPatient(tenantId(), patientId);
    const encounterId = requireUuid(body?.encounterId, 'encounterId');
    const encounter = await this.core.getEncounterOfPatient(tenantId(), patientId, encounterId);
    if (CLOSED_ENCOUNTER.has(encounter.status)) throw new BadRequestException(`The encounter is ${encounter.status}`);
    const dx = rule(() => validateDiagnosis(body));
    const staffId = body?.staffId ? requireUuid(body.staffId, 'staffId') : encounter.primaryStaffId;
    if (!staffId) throw new BadRequestException('The encounter has no clinician; pass staffId');

    const teethText = dx.teeth.length ? `Teeth (FDI): ${dx.teeth.join(', ')}` : '';
    const created = await this.api.request<{ id: string }>(caller, 'POST', '/diagnoses', {
      encounterId, patientId,
      icdCode: dx.icdCode, icdVersion: ICD_VERSION, diagnosisName: dx.label,
      diagnosisType: dx.diagnosisType, diagnosedBy: staffId,
      clinicalNotes: [teethText, dx.notes].filter(Boolean).join('. ') || undefined,
    });
    try {
      const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
        `INSERT INTO plugin_dental.diagnoses
           (id, tenant_id, patient_id, encounter_id, encounter_diagnosis_id, icd_code, label, diagnosis_type, teeth, status, notes,
            created_by, updated_by, created_at, updated_at)
         VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7, $8::smallint[], 'active', $9, $10::uuid, $10::uuid, NOW(), NOW())
         RETURNING id`,
        tenantId(), patientId, encounterId, created?.id ?? null, dx.icdCode, dx.label, dx.diagnosisType, dx.teeth, dx.notes, userId(),
      );
      return this.get(rows[0]!.id);
    } catch (err) {
      // Keep core and plugin in step: remove the core diagnosis we just made.
      if (created?.id) {
        await this.api.request(caller, 'DELETE', `/diagnoses/${created.id}`).catch((e) =>
          this.logger.error(`Could not remove core diagnosis ${created.id} after a failed insert: ${(e as Error).message}`));
      }
      throw err;
    }
  }

  /** Teeth, notes, and active/resolved status. Changes stay in the plugin; the core diagnosis is unchanged. */
  async update(id: string, body: Record<string, unknown>): Promise<DentalDiagnosis> {
    const current = await this.get(id);
    if (current.status === 'entered_in_error') throw new BadRequestException('This diagnosis was entered in error');
    const merged = rule(() => validateDiagnosis({
      icdCode: current.icdCode, label: current.label, diagnosisType: current.diagnosisType,
      teeth: body?.teeth !== undefined ? body.teeth : current.teeth,
      notes: body?.notes !== undefined ? body.notes : current.notes,
    }));
    const status = body?.status === undefined ? current.status : String(body.status);
    if (status !== 'active' && status !== 'resolved') throw new BadRequestException('status must be active or resolved');
    await this.prisma.$executeRawUnsafe(
      `UPDATE plugin_dental.diagnoses SET teeth = $3::smallint[], notes = $4, status = $5, updated_by = $6::uuid, updated_at = NOW()
        WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      id, tenantId(), merged.teeth, merged.notes, status, userId(),
    );
    return this.get(id);
  }

  /** Withdraws a wrong diagnosis: deletes the core diagnosis and keeps the plugin row, marked, for the record. */
  async enteredInError(id: string, reasonRaw: unknown, caller: CallerHeaders): Promise<DentalDiagnosis> {
    const current = await this.get(id);
    if (current.status === 'entered_in_error') throw new BadRequestException('Already entered in error');
    const reason = reasonRaw ? String(reasonRaw).trim().slice(0, 1000) : '';
    if (!reason) throw new BadRequestException('A reason is required');
    const used = await this.prisma.$queryRawUnsafe<Array<{ n: bigint }>>(
      `SELECT COUNT(*) AS n FROM plugin_dental.procedures WHERE tenant_id = $1::uuid AND diagnosis_id = $2::uuid AND status <> 'cancelled'`,
      tenantId(), id,
    );
    if (Number(used[0]?.n ?? 0) > 0) throw new BadRequestException('A procedure is linked to this diagnosis; cancel or relink it first');
    if (current.encounterDiagnosisId) {
      try {
        await this.api.request(caller, 'DELETE', `/diagnoses/${current.encounterDiagnosisId}`);
      } catch (err) {
        if (!(err instanceof HttpException && err.getStatus() === 404)) throw err;
      }
    }
    await this.prisma.$executeRawUnsafe(
      `UPDATE plugin_dental.diagnoses SET status = 'entered_in_error', status_reason = $3, updated_by = $4::uuid, updated_at = NOW()
        WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      id, tenantId(), reason, userId(),
    );
    return this.get(id);
  }
}
