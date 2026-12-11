import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '@zeal/database-clinical';
import { CoreApiClient, type CallerHeaders } from '../common/core-api.client';
import { CoreQueries, type CoreMedication } from '../common/core-queries';
import { requireUuid, rule, tenantId, userId } from '../common/request';
import { isUuid, toCamel } from '../common/sql';
import { CLOSED_ENCOUNTER } from '../clinical/diagnoses.service';
import {
  RX_LANGUAGES, RX_ROUTES, renderInstruction, rxWarnings, unacknowledged, validateRxItems,
  type InstructionTranslation, type RxDrug, type RxItemInput, type RxWarning,
} from '../rules/rx-safety';

export interface TemplateRow { code: string; name: string; indication: string | null; items: unknown; instructionCodes: string[] }
export interface InstructionRow { code: string; category: string; translations: Record<string, InstructionTranslation> }

/**
 * Dental prescriptions. The drug lines are written to core with the caller's
 * token (`POST /prescription-headers`, so core `prescription.create` applies and
 * the pharmacy queue picks them up); the plugin keeps the template used, the
 * safety warnings shown and acknowledged, and the patient instructions given.
 */
@Injectable()
export class RxService {
  private readonly logger = new Logger('DentalRx');

  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreQueries,
    private readonly api: CoreApiClient,
  ) {}

  async reference() {
    const templates = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT code, name, indication, items, instruction_codes FROM plugin_dental.rx_templates
        WHERE tenant_id = $1::uuid AND active ORDER BY name`, tenantId(),
    );
    const instructions = await this.instructions();
    // Template lines name medications by local code; resolve them so the client can send medicationId.
    const rows = templates.map((r) => toCamel<TemplateRow>(r));
    const codes = [...new Set(rows.flatMap((t) => (Array.isArray(t.items) ? t.items : []).map((i) => (i as { medicationCode?: string }).medicationCode)).filter((c): c is string => !!c))];
    const meds = new Map((await this.core.medicationsByCodes(tenantId(), codes)).map((m) => [m.code, m]));
    return {
      languages: RX_LANGUAGES,
      routes: RX_ROUTES,
      templates: rows.map((t) => ({
        ...t,
        items: (Array.isArray(t.items) ? t.items : []).map((i) => {
          const line = i as Record<string, unknown> & { medicationCode?: string };
          const m = line.medicationCode ? meds.get(line.medicationCode) : undefined;
          return { ...line, medicationId: m?.id ?? null };
        }),
      })),
      instructions: instructions.map((i) => ({
        code: i.code, category: i.category, title: i.translations.en?.title ?? i.code,
        languages: Object.keys(i.translations).filter((l) => i.translations[l]?.title),
      })),
    };
  }

  private async instructions(codes?: string[]): Promise<InstructionRow[]> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT code, category, translations FROM plugin_dental.instruction_templates
        WHERE tenant_id = $1::uuid AND active ${codes ? 'AND code = ANY($2::text[])' : ''} ORDER BY category, code`,
      ...(codes ? [tenantId(), codes] : [tenantId()]),
    );
    return rows.map((r) => toCamel<InstructionRow>(r));
  }

  medications(search: string) {
    if (search.trim().length < 2) return [];
    return this.core.searchMedications(tenantId(), search);
  }

  private async alertCodes(patientId: string): Promise<string[]> {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ code: string }>>(
      'SELECT code FROM plugin_dental.medical_alerts WHERE tenant_id = $1::uuid AND patient_id = $2::uuid AND active',
      tenantId(), patientId,
    );
    return rows.map((r) => r.code);
  }

  /** Drug lines enriched with the medication master (class, interactions, contraindications). */
  private async drugs(items: Array<Pick<RxItemInput, 'medicationId' | 'drugName' | 'genericName'>>): Promise<{ drugs: RxDrug[]; meds: Map<string, CoreMedication> }> {
    const ids = [...new Set(items.map((i) => i.medicationId).filter((x): x is string => isUuid(x)))];
    const meds = new Map((await this.core.medicationsByIds(tenantId(), ids)).map((m) => [m.id, m]));
    const drugs = items.map((i) => {
      const m = i.medicationId ? meds.get(i.medicationId) : undefined;
      if (i.medicationId && !m) throw new BadRequestException(`Unknown medication ${i.medicationId}`);
      return {
        drugName: i.drugName || m?.medicationName || '',
        genericName: i.genericName ?? m?.genericName ?? null,
        drugClass: m?.drugClass ?? null,
        interactions: m?.interactions ?? [],
        contraindications: m?.contraindications ?? [],
      };
    });
    return { drugs, meds };
  }

  /** The warnings a prescription would raise, and what they were checked against. */
  async check(patientId: string, body: Record<string, unknown>) {
    await this.core.getPatient(tenantId(), patientId);
    const raw = Array.isArray(body?.items) ? (body.items as Array<Record<string, unknown>>) : [];
    if (raw.length > 10) throw new BadRequestException('At most 10 drugs per prescription');
    const items = raw.map((r) => ({
      medicationId: isUuid(r.medicationId) ? r.medicationId : null,
      drugName: String(r.drugName ?? '').trim(),
      genericName: r.genericName ? String(r.genericName).trim() : null,
    })).filter((i) => i.drugName || i.medicationId);
    const context = { alerts: await this.alertCodes(patientId), ...(await this.core.medicationHistory(tenantId(), patientId)) };
    const { drugs } = await this.drugs(items);
    return { warnings: rxWarnings(drugs, context), context };
  }

  /**
   * Issues a prescription in an encounter. Every warning must be acknowledged
   * (by key) or the call is refused with the warnings, so the prescriber sees
   * what the server found even if the screen was out of date.
   */
  async issue(encounterId: string, body: Record<string, unknown>, caller: CallerHeaders) {
    const enc = await this.prisma.$queryRawUnsafe<Array<{ patient_id: string; status: string; primary_staff_id: string | null }>>(
      'SELECT patient_id, status, primary_staff_id FROM public.encounters WHERE id = $1::uuid AND tenant_id = $2::uuid',
      encounterId, tenantId(),
    );
    const e = enc[0];
    if (!e) throw new NotFoundException('Encounter not found');
    if (CLOSED_ENCOUNTER.has(e.status)) throw new BadRequestException(`The encounter is ${e.status}`);
    const patientId = e.patient_id;

    const items = rule(() => validateRxItems(body?.items));
    const language = String(body?.language ?? 'en');
    if (!(RX_LANGUAGES as readonly string[]).includes(language)) throw new BadRequestException(`language must be one of ${RX_LANGUAGES.join(', ')}`);
    const instructionCodes = Array.isArray(body?.instructionCodes) ? [...new Set((body.instructionCodes as unknown[]).map(String))] : [];
    const instructions = await this.instructions(instructionCodes.length ? instructionCodes : []);
    const missing = instructionCodes.filter((c) => !instructions.some((i) => i.code === c));
    if (missing.length) throw new BadRequestException(`Unknown instruction ${missing.join(', ')}`);
    const templateCode = body?.templateCode ? String(body.templateCode).slice(0, 40) : null;
    const prescriberStaffId = body?.prescriberStaffId ? requireUuid(body.prescriberStaffId, 'prescriberStaffId') : e.primary_staff_id;
    if (!prescriberStaffId) throw new BadRequestException('Choose the prescriber: the encounter has no primary clinician');
    const prescriberName = body?.prescriberName ? String(body.prescriberName).trim().slice(0, 150) : undefined;
    const notes = body?.notes ? String(body.notes).trim().slice(0, 2000) || null : null;
    const acknowledged = Array.isArray(body?.acknowledgedWarnings) ? (body.acknowledgedWarnings as unknown[]).map(String) : [];

    const context = { alerts: await this.alertCodes(patientId), ...(await this.core.medicationHistory(tenantId(), patientId)) };
    const { drugs, meds } = await this.drugs(items);
    const warnings = rxWarnings(drugs, context);
    const open = unacknowledged(warnings, acknowledged);
    if (open.length) {
      throw new BadRequestException({ message: `Acknowledge ${open.length} warning(s) before issuing`, warnings: open });
    }

    const arabic = language === 'ar';
    const coreItems = items.map((i) => {
      const m = i.medicationId ? meds.get(i.medicationId) : undefined;
      return {
        drugCode: m?.code ?? `DENTAL-${i.drugName.toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 40)}`,
        codeSystem: m?.codeSystem ?? 'local',
        drugName: i.drugName,
        ...(i.genericName ? { genericName: i.genericName } : {}),
        dosage: i.dosage,
        route: i.route,
        frequency: i.frequency,
        ...(i.duration ? { duration: i.duration } : {}),
        ...(i.quantity ? { quantity: i.quantity } : {}),
        ...(i.instructions ? (arabic ? { instructionsAr: i.instructions } : { instructions: i.instructions }) : {}),
      };
    });

    const id = randomUUID();
    const header = await this.api.request<{ id: string; prescriptionNumber: string }>(caller, 'POST', '/prescription-headers', {
      encounterId, patientId, prescribedBy: prescriberStaffId,
      ...(prescriberName ? { prescribedByName: prescriberName } : {}),
      notes: [templateCode ? `Dental template ${templateCode}` : 'Dental prescription', notes].filter(Boolean).join(' · '),
      items: coreItems,
    });
    try {
      await this.prisma.$executeRawUnsafe(
        `INSERT INTO plugin_dental.rx_issues
           (id, tenant_id, patient_id, encounter_id, prescription_id, prescription_number, template_code, items, warnings,
            acknowledged_warnings, instruction_codes, language, prescriber_staff_id, notes, issued_by, issued_at)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6, $7, $8::jsonb, $9::jsonb, $10::text[], $11::text[], $12, $13::uuid, $14, $15::uuid, NOW())`,
        id, tenantId(), patientId, encounterId, header.id, header.prescriptionNumber, templateCode, JSON.stringify(items),
        JSON.stringify(warnings), warnings.map((w) => w.key), instructionCodes, language, prescriberStaffId, notes, userId(),
      );
    } catch (err) {
      this.logger.error(`Dental Rx insert failed; cancelling core prescription ${header.id}: ${(err as Error).message}`);
      await this.api.request(caller, 'POST', `/prescription-headers/${header.id}/cancel`, { reason: 'Dental record could not be saved' })
        .catch((e) => this.logger.error(`Could not cancel core prescription ${header.id}: ${(e as Error).message}`));
      throw err;
    }
    return this.get(id);
  }

  async list(patientId: string, q: { encounterId?: string }) {
    await this.core.getPatient(tenantId(), patientId);
    const params: unknown[] = [tenantId(), patientId];
    let where = 'tenant_id = $1::uuid AND patient_id = $2::uuid';
    if (q.encounterId) { params.push(requireUuid(q.encounterId, 'encounterId')); where += ' AND encounter_id = $3::uuid'; }
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT * FROM plugin_dental.rx_issues WHERE ${where} ORDER BY issued_at DESC LIMIT 200`, ...params,
    );
    const issues = rows.map((r) => toCamel<Record<string, unknown> & { prescriptionId: string | null }>(r));
    const statuses = await this.core.prescriptionStatuses(tenantId(), issues.map((i) => i.prescriptionId).filter((x): x is string => !!x));
    return issues.map((i) => ({ ...i, prescriptionStatus: i.prescriptionId ? statuses.get(i.prescriptionId)?.status ?? null : null }));
  }

  /** One issue with its instructions rendered in its language (for the printed sheet). */
  async get(id: string) {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      'SELECT * FROM plugin_dental.rx_issues WHERE id = $1::uuid AND tenant_id = $2::uuid', id, tenantId(),
    );
    if (!rows[0]) throw new NotFoundException('Prescription not found');
    const issue = toCamel<Record<string, unknown> & { patientId: string; prescriptionId: string | null; instructionCodes: string[]; language: string }>(rows[0]);
    const statuses = await this.core.prescriptionStatuses(tenantId(), issue.prescriptionId ? [issue.prescriptionId] : []);
    const instructions = issue.instructionCodes.length ? await this.instructions(issue.instructionCodes) : [];
    const patient = await this.core.getPatient(tenantId(), issue.patientId);
    return {
      ...issue,
      prescriptionStatus: issue.prescriptionId ? statuses.get(issue.prescriptionId)?.status ?? null : null,
      patient: { id: patient.id, mrn: patient.mrn, displayName: patient.displayName, ageYears: CoreQueries.ageYears(patient.dateOfBirth) },
      instructions: instructions.map((i) => ({ code: i.code, category: i.category, ...renderInstruction(i.translations, issue.language) })),
    };
  }
}
