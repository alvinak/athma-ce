import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@zeal/database-clinical';
import { CoreQueries } from '../common/core-queries';
import { requireUuid, rule, tenantId, userId } from '../common/request';
import { toCamel } from '../common/sql';
import { AlertSeverity, alertDefinition, compareAlerts, isSeverity, resolveAlertInput } from '../rules/medical-alerts';

export interface MedicalAlert {
  id: string;
  patientId: string;
  code: string;
  label: string;
  category: string;
  severity: AlertSeverity;
  note: string | null;
  active: boolean;
  updatedAt: Date;
  updatedBy: string | null;
}

export interface AlertReview {
  id: string;
  patientId: string;
  encounterId: string | null;
  snapshot: Array<{ code: string; severity: AlertSeverity; note: string | null }>;
  notes: string | null;
  reviewedBy: string | null;
  reviewedAt: Date;
}

@Injectable()
export class AlertsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreQueries,
  ) {}

  private decorate(row: Record<string, unknown>): MedicalAlert {
    const a = toCamel<MedicalAlert>(row);
    const def = alertDefinition(a.code);
    return { ...a, label: def.label, category: def.category };
  }

  private async rows(patientId: string, activeOnly: boolean): Promise<MedicalAlert[]> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT id, patient_id, code, severity, note, active, updated_at, updated_by
         FROM plugin_dental.medical_alerts
        WHERE tenant_id = $1::uuid AND patient_id = $2::uuid ${activeOnly ? 'AND active = true' : ''}`,
      tenantId(), patientId,
    );
    return rows.map((r) => this.decorate(r)).sort((a, b) => Number(b.active) - Number(a.active) || compareAlerts(a, b));
  }

  /** Active alerts (critical first), inactive ones after, plus the latest review. */
  async forPatient(patientId: string) {
    await this.core.getPatient(tenantId(), patientId);
    const [alerts, reviews] = await Promise.all([this.rows(patientId, false), this.reviews(patientId, 1)]);
    return { alerts, lastReview: reviews[0] ?? null };
  }

  /** Creates the alert, or updates it if the patient already has this code. */
  async upsert(patientId: string, input: { code?: string; severity?: string; note?: string; active?: boolean }) {
    await this.core.getPatient(tenantId(), patientId);
    const v = rule(() => resolveAlertInput({ code: input.code ?? '', severity: input.severity ?? null, note: input.note ?? null }));
    const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `INSERT INTO plugin_dental.medical_alerts
         (id, tenant_id, patient_id, code, severity, note, active, created_by, updated_by, created_at, updated_at)
       VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3, $4, $5, $6, $7::uuid, $7::uuid, NOW(), NOW())
       ON CONFLICT (tenant_id, patient_id, code) DO UPDATE
         SET severity = EXCLUDED.severity, note = EXCLUDED.note, active = EXCLUDED.active,
             updated_by = EXCLUDED.updated_by, updated_at = NOW()
       RETURNING id`,
      tenantId(), patientId, v.code, v.severity, v.note, input.active ?? true, userId(),
    );
    return this.get(rows[0]!.id);
  }

  async get(id: string): Promise<MedicalAlert> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT id, patient_id, code, severity, note, active, updated_at, updated_by
         FROM plugin_dental.medical_alerts WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      id, tenantId(),
    );
    if (!rows[0]) throw new NotFoundException('Medical alert not found');
    return this.decorate(rows[0]);
  }

  async update(id: string, input: { severity?: string; note?: string | null; active?: boolean }) {
    const current = await this.get(id);
    if (input.severity !== undefined && !isSeverity(input.severity)) {
      throw new BadRequestException('severity must be info, caution or critical');
    }
    const v = rule(() => resolveAlertInput({
      code: current.code,
      severity: input.severity ?? current.severity,
      note: input.note === undefined ? current.note : input.note,
    }));
    await this.prisma.$executeRawUnsafe(
      `UPDATE plugin_dental.medical_alerts
          SET severity = $3, note = $4, active = $5, updated_by = $6::uuid, updated_at = NOW()
        WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      id, tenantId(), v.severity, v.note, input.active ?? current.active, userId(),
    );
    return this.get(id);
  }

  /** Records that the alert list was reviewed, keeping a snapshot of the active alerts. */
  async review(patientId: string, input: { notes?: string; encounterId?: string }) {
    await this.core.getPatient(tenantId(), patientId);
    const encounterId = input.encounterId ? requireUuid(input.encounterId, 'encounterId') : null;
    const snapshot = (await this.rows(patientId, true)).map((a) => ({ code: a.code, severity: a.severity, note: a.note }));
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO plugin_dental.medical_alert_reviews
         (id, tenant_id, patient_id, encounter_id, snapshot, notes, reviewed_by, reviewed_at)
       VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4::jsonb, $5, $6::uuid, NOW())`,
      tenantId(), patientId, encounterId, JSON.stringify(snapshot), input.notes?.trim() || null, userId(),
    );
    return (await this.reviews(patientId, 1))[0]!;
  }

  async reviews(patientId: string, limit = 50): Promise<AlertReview[]> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT id, patient_id, encounter_id, snapshot, notes, reviewed_by, reviewed_at
         FROM plugin_dental.medical_alert_reviews
        WHERE tenant_id = $1::uuid AND patient_id = $2::uuid
        ORDER BY reviewed_at DESC LIMIT ${Math.max(1, Math.min(500, Math.floor(limit)))}`,
      tenantId(), patientId,
    );
    return rows.map((r) => toCamel<AlertReview>(r));
  }
}
