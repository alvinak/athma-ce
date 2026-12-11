import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '@zeal/database-clinical';

/**
 * Every read the dental plugin makes against core (public.*) tables lives here,
 * so a core schema change has one place to fix. Reads only: core writes go
 * through core HTTP APIs. Each query is dry-run (LIMIT 0) at start-up and a
 * failure is logged loudly, so a core column rename shows up at boot rather
 * than on a patient's chart.
 */
@Injectable()
export class CoreQueries implements OnModuleInit {
  private readonly logger = new Logger('DentalCoreQueries');

  constructor(private readonly prisma: PrismaService) {}

  private static readonly CHECKS: Record<string, string> = {
    patient: 'SELECT id, tenant_id, mrn, first_name, last_name, display_name, date_of_birth, gender, phone_number FROM public.patients LIMIT 0',
    encounter: 'SELECT id, tenant_id, patient_id, encounter_type, status, start_time, primary_staff_id, facility_id FROM public.encounters LIMIT 0',
    clinicalOrder: 'SELECT id, tenant_id, patient_id, encounter_id, status FROM public.clinical_orders LIMIT 0',
    consentTemplate: 'SELECT id, tenant_id, template_code, consent_type, title, description, content, legal_text, requires_witness, version, status, metadata FROM public.consent_templates LIMIT 0',
    patientConsent: 'SELECT id, tenant_id, consent_status, is_active FROM public.patient_consents LIMIT 0',
    medication: 'SELECT id, tenant_id, medication_name, generic_name, brand_name, local_code, ndc_code, dosage_form, strength, route, drug_class, therapeutic_class, controlled_substance, default_frequency, default_duration, contraindications, drug_interactions, is_active FROM public.medication_master LIMIT 0',
    encounterHistory: 'SELECT id, tenant_id, patient_id, allergies, current_medications FROM public.encounters LIMIT 0',
    triage: 'SELECT tenant_id, encounter_id, patient_id, allergies, current_medications, created_at FROM public.triage LIMIT 0',
    prescription: 'SELECT id, tenant_id, patient_id, prescription_number, status FROM public.prescriptions LIMIT 0',
    prescriptionOrder: 'SELECT tenant_id, patient_id, prescription_id, drug_name, generic_name, status FROM public.prescription_orders LIMIT 0',
    appointment: 'SELECT id, tenant_id, patient_id, facility_id, space_id, staff_id, staff_display_name, appointment_type, status, start_time, end_time, notes, linked_encounter_id, cancellation_reason FROM public.appointments LIMIT 0',
    appointmentResource: 'SELECT id, tenant_id, appointment_id, resource_type, resource_id, resource_role, start_time, end_time, preparation_start, cleanup_end, status FROM public.appointment_resources LIMIT 0',
    resourceBlock: 'SELECT id, tenant_id, resource_type, resource_id, facility_id, block_type, start_datetime, end_datetime, reason, approval_status FROM public.resource_blocks LIMIT 0',
    spaceSchedule: 'SELECT id, tenant_id, space_id, day_of_week, start_time, end_time, is_available, effective_from, effective_to FROM public.space_schedules LIMIT 0',
  };

  async onModuleInit(): Promise<void> {
    for (const [name, sql] of Object.entries(CoreQueries.CHECKS)) {
      try {
        await this.prisma.$queryRawUnsafe(sql);
      } catch (err) {
        this.logger.error(`Core query '${name}' no longer matches the core schema: ${(err as Error).message}`);
      }
    }
  }

  async getPatient(tenantId: string, patientId: string): Promise<{
    id: string; mrn: string; displayName: string; dateOfBirth: Date | null; gender: string | null;
  }> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT id, mrn, COALESCE(NULLIF(display_name, ''), CONCAT(first_name, ' ', last_name)) AS display_name,
              date_of_birth, gender
         FROM public.patients WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      patientId, tenantId,
    );
    const r = rows[0];
    if (!r) throw new NotFoundException('Patient not found');
    return {
      id: r.id as string,
      mrn: r.mrn as string,
      displayName: r.display_name as string,
      dateOfBirth: (r.date_of_birth as Date | null) ?? null,
      gender: (r.gender as string | null) ?? null,
    };
  }

  /** Age in whole years on `at`, or null without a date of birth. */
  static ageYears(dateOfBirth: Date | null, at: Date = new Date()): number | null {
    if (!dateOfBirth) return null;
    const dob = new Date(dateOfBirth);
    let age = at.getUTCFullYear() - dob.getUTCFullYear();
    const beforeBirthday = at.getUTCMonth() < dob.getUTCMonth()
      || (at.getUTCMonth() === dob.getUTCMonth() && at.getUTCDate() < dob.getUTCDate());
    if (beforeBirthday) age -= 1;
    return age;
  }

  /** The encounter, checked to belong to the patient (400 otherwise). */
  async getEncounterOfPatient(tenantId: string, patientId: string, encounterId: string): Promise<{
    id: string; encounterType: string | null; status: string; primaryStaffId: string | null; facilityId: string | null; startTime: Date;
  }> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT id, patient_id, encounter_type, status, primary_staff_id, facility_id, start_time
         FROM public.encounters WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      encounterId, tenantId,
    );
    const r = rows[0];
    if (!r || r.patient_id !== patientId) throw new BadRequestException('encounterId does not belong to this patient');
    return {
      id: r.id as string,
      encounterType: (r.encounter_type as string | null) ?? null,
      status: String(r.status ?? ''),
      primaryStaffId: (r.primary_staff_id as string | null) ?? null,
      facilityId: (r.facility_id as string | null) ?? null,
      startTime: r.start_time as Date,
    };
  }

  /** Active consent templates of the tenant; all of them, or those with the given codes. */
  async consentTemplates(tenantId: string, codes?: string[]): Promise<CoreConsentTemplate[]> {
    const params: unknown[] = [tenantId];
    let where = "tenant_id = $1::uuid AND status = 'active'";
    if (codes) { params.push(codes); where += ' AND template_code = ANY($2::text[])'; }
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT template_code, consent_type, title, description, content, legal_text, requires_witness, version, metadata
         FROM public.consent_templates WHERE ${where} ORDER BY template_code`,
      ...params,
    );
    return rows.map((r) => ({
      templateCode: r.template_code as string,
      consentType: r.consent_type as string,
      title: r.title,
      description: r.description,
      content: r.content,
      legalText: r.legal_text ?? null,
      requiresWitness: Boolean(r.requires_witness),
      version: Number(r.version),
      metadata: (r.metadata ?? {}) as Record<string, unknown>,
    }));
  }

  /** Status of a core patient consent, or null when it does not exist. */
  async patientConsentStatus(tenantId: string, consentId: string): Promise<string | null> {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ consent_status: string }>>(
      'SELECT consent_status FROM public.patient_consents WHERE id = $1::uuid AND tenant_id = $2::uuid',
      consentId, tenantId,
    );
    return rows[0]?.consent_status ?? null;
  }

  /** Status of a core clinical order, or null when it no longer exists. */
  async clinicalOrderStatus(tenantId: string, orderId: string): Promise<string | null> {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ status: string }>>(
      'SELECT status FROM public.clinical_orders WHERE id = $1::uuid AND tenant_id = $2::uuid',
      orderId, tenantId,
    );
    return rows[0]?.status ?? null;
  }

  private static readonly MEDICATION_COLUMNS = `id, medication_name, generic_name, brand_name, local_code, ndc_code, dosage_form, strength, route,
    COALESCE(drug_class, therapeutic_class) AS drug_class, controlled_substance, default_frequency, default_duration,
    COALESCE(contraindications, '{}') AS contraindications, COALESCE(drug_interactions, '{}') AS drug_interactions`;

  private static medication(r: Record<string, unknown>): CoreMedication {
    const local = (r.local_code as string | null) ?? null;
    const ndc = (r.ndc_code as string | null) ?? null;
    return {
      id: r.id as string,
      medicationName: r.medication_name as string,
      genericName: (r.generic_name as string | null) ?? null,
      brandName: (r.brand_name as string | null) ?? null,
      code: local ?? ndc ?? (r.id as string),
      codeSystem: local || !ndc ? 'local' : 'NDC',
      dosageForm: r.dosage_form as string,
      strength: (r.strength as string | null) ?? null,
      route: (r.route as string | null) ?? null,
      drugClass: (r.drug_class as string | null) ?? null,
      controlledSubstance: !!r.controlled_substance,
      defaultFrequency: (r.default_frequency as string | null) ?? null,
      defaultDuration: (r.default_duration as string | null) ?? null,
      contraindications: (r.contraindications as string[] | null) ?? [],
      interactions: (r.drug_interactions as string[] | null) ?? [],
    };
  }

  /** Active medications of the tenant and global ones, by name or code. */
  async searchMedications(tenantId: string, search: string, limit = 20): Promise<CoreMedication[]> {
    const q = `%${search.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${CoreQueries.MEDICATION_COLUMNS} FROM public.medication_master
        WHERE (tenant_id = $1::uuid OR tenant_id IS NULL) AND is_active = true
          AND (medication_name ILIKE $2 OR generic_name ILIKE $2 OR brand_name ILIKE $2 OR local_code ILIKE $2)
        ORDER BY medication_name, strength LIMIT $3`,
      tenantId, q, Math.min(Math.max(limit, 1), 50),
    );
    return rows.map((r) => CoreQueries.medication(r));
  }

  /** Medications by id (tenant or global, active or not); missing ids are left out. */
  async medicationsByIds(tenantId: string, ids: string[]): Promise<CoreMedication[]> {
    if (!ids.length) return [];
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${CoreQueries.MEDICATION_COLUMNS} FROM public.medication_master
        WHERE (tenant_id = $1::uuid OR tenant_id IS NULL) AND id = ANY($2::uuid[])`,
      tenantId, ids,
    );
    return rows.map((r) => CoreQueries.medication(r));
  }

  /** Medications by local code (tenant row wins over a global one). */
  async medicationsByCodes(tenantId: string, codes: string[]): Promise<CoreMedication[]> {
    if (!codes.length) return [];
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT DISTINCT ON (local_code) ${CoreQueries.MEDICATION_COLUMNS} FROM public.medication_master
        WHERE (tenant_id = $1::uuid OR tenant_id IS NULL) AND local_code = ANY($2::text[]) AND is_active = true
        ORDER BY local_code, tenant_id NULLS LAST`,
      tenantId, codes,
    );
    return rows.map((r) => CoreQueries.medication(r));
  }

  /**
   * Free-text allergies and current medications for prescribing checks: from
   * the patient's encounters and triage (most recent first) and the drug names
   * of active core prescriptions. Core has no structured allergy list.
   */
  async medicationHistory(tenantId: string, patientId: string): Promise<{ allergies: string[]; currentMedications: string[] }> {
    const enc = await this.prisma.$queryRawUnsafe<Array<{ allergies: unknown; current_medications: unknown }>>(
      `SELECT allergies, current_medications FROM public.encounters
        WHERE tenant_id = $1::uuid AND patient_id = $2::uuid ORDER BY start_time DESC LIMIT 20`,
      tenantId, patientId,
    );
    const tri = await this.prisma.$queryRawUnsafe<Array<{ allergies: unknown; current_medications: unknown }>>(
      `SELECT allergies, current_medications FROM public.triage
        WHERE tenant_id = $1::uuid AND patient_id = $2::uuid ORDER BY created_at DESC LIMIT 20`,
      tenantId, patientId,
    );
    const rx = await this.prisma.$queryRawUnsafe<Array<{ drug_name: string; generic_name: string | null }>>(
      `SELECT drug_name, generic_name FROM public.prescription_orders
        WHERE tenant_id = $1::uuid AND patient_id = $2::uuid AND status = 'active' ORDER BY created_at DESC LIMIT 50`,
      tenantId, patientId,
    );
    const texts = (v: unknown): string[] => {
      const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,;\n]/) : [];
      return list.map((x) => (typeof x === 'string' ? x : (x as { name?: string; substance?: string; allergen?: string })?.name
        ?? (x as { substance?: string })?.substance ?? (x as { allergen?: string })?.allergen ?? '')).map((x) => String(x).trim()).filter(Boolean);
    };
    const uniq = (xs: string[]) => [...new Map(xs.map((x) => [x.toLowerCase(), x])).values()];
    return {
      allergies: uniq([...enc, ...tri].flatMap((r) => texts(r.allergies))),
      currentMedications: uniq([
        ...[...enc, ...tri].flatMap((r) => texts(r.current_medications)),
        ...rx.map((r) => r.generic_name && r.generic_name !== r.drug_name ? `${r.drug_name} (${r.generic_name})` : r.drug_name),
      ]),
    };
  }

  /** Number and status of core prescriptions by id. */
  async prescriptionStatuses(tenantId: string, ids: string[]): Promise<Map<string, { number: string; status: string }>> {
    if (!ids.length) return new Map();
    const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string; prescription_number: string; status: string }>>(
      'SELECT id, prescription_number, status FROM public.prescriptions WHERE tenant_id = $1::uuid AND id = ANY($2::uuid[])',
      tenantId, ids,
    );
    return new Map(rows.map((r) => [r.id, { number: r.prescription_number, status: r.status }]));
  }

  // ─── Scheduling ───────────────────────────────────────────────────────────

  /**
   * Core appointments holding one of these chairs (space resources) between
   * `from` and `to`, with the chair window including set-up and cleanup.
   * Cancelled resources are left out.
   */
  async chairAppointments(tenantId: string, chairIds: string[], from: Date, to: Date): Promise<CoreChairAppointment[]> {
    if (!chairIds.length) return [];
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT a.id, a.patient_id, a.facility_id, a.staff_id, a.staff_display_name, a.appointment_type, a.status, a.start_time, a.end_time,
              a.notes, a.linked_encounter_id, a.cancellation_reason,
              r.resource_id AS chair_id, r.status AS resource_status, r.preparation_start, r.cleanup_end,
              p.mrn, COALESCE(NULLIF(p.display_name, ''), CONCAT(p.first_name, ' ', p.last_name)) AS patient_name, p.date_of_birth
         FROM public.appointment_resources r
         JOIN public.appointments a ON a.id = r.appointment_id AND a.tenant_id = r.tenant_id
         JOIN public.patients p ON p.id = a.patient_id AND p.tenant_id = a.tenant_id
        WHERE r.tenant_id = $1::uuid AND r.resource_type = 'space' AND r.resource_id = ANY($2::uuid[])
          AND r.status <> 'cancelled' AND a.status <> 'cancelled'
          AND COALESCE(r.preparation_start, r.start_time) < $4 AND COALESCE(r.cleanup_end, r.end_time) > $3
        ORDER BY a.start_time`,
      tenantId, chairIds, from, to,
    );
    return rows.map((r) => ({
      id: r.id as string,
      patientId: r.patient_id as string,
      patientName: r.patient_name as string,
      mrn: r.mrn as string,
      ageYears: CoreQueries.ageYears((r.date_of_birth as Date | null) ?? null),
      facilityId: r.facility_id as string,
      staffId: (r.staff_id as string | null) ?? null,
      staffName: (r.staff_display_name as string | null) ?? null,
      appointmentType: r.appointment_type as string,
      status: r.status as string,
      startTime: r.start_time as Date,
      endTime: r.end_time as Date,
      preparationStart: (r.preparation_start as Date | null) ?? null,
      cleanupEnd: (r.cleanup_end as Date | null) ?? null,
      chairId: r.chair_id as string,
      notes: (r.notes as string | null) ?? null,
      linkedEncounterId: (r.linked_encounter_id as string | null) ?? null,
      cancellationReason: (r.cancellation_reason as string | null) ?? null,
    }));
  }

  /**
   * Busy windows of a chair: live bookings with their set-up and cleanup
   * (completed ones only for what is left of their cleanup) and approved
   * blocks. No-shows free the chair.
   */
  async chairBusy(tenantId: string, chairId: string, from: Date, to: Date): Promise<Array<{ start: number; end: number }>> {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ s: Date; e: Date }>>(
      `SELECT COALESCE(r.preparation_start, r.start_time) AS s, COALESCE(r.cleanup_end, r.end_time) AS e
         FROM public.appointment_resources r
         JOIN public.appointments a ON a.id = r.appointment_id AND a.tenant_id = r.tenant_id
        WHERE r.tenant_id = $1::uuid AND r.resource_type = 'space' AND r.resource_id = $2::uuid
          AND r.status IN ('allocated', 'confirmed', 'in_use', 'completed') AND a.status NOT IN ('cancelled', 'no_show')
          AND COALESCE(r.preparation_start, r.start_time) < $4 AND COALESCE(r.cleanup_end, r.end_time) > $3
       UNION ALL
       SELECT b.start_datetime, b.end_datetime FROM public.resource_blocks b
        WHERE b.tenant_id = $1::uuid AND b.resource_type = 'space' AND b.resource_id = $2::uuid AND b.approval_status = 'approved'
          AND b.start_datetime < $4 AND b.end_datetime > $3`,
      tenantId, chairId, from, to,
    );
    return rows.map((r) => ({ start: new Date(r.s).getTime(), end: new Date(r.e).getTime() }));
  }

  /** Resource blocks (any approval state except rejected) on these chairs. */
  async chairBlocks(tenantId: string, chairIds: string[], from: Date, to: Date): Promise<Array<{
    id: string; chairId: string; blockType: string; startTime: Date; endTime: Date; reason: string | null; approvalStatus: string;
  }>> {
    if (!chairIds.length) return [];
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT id, resource_id, block_type, start_datetime, end_datetime, reason, approval_status FROM public.resource_blocks
        WHERE tenant_id = $1::uuid AND resource_type = 'space' AND resource_id = ANY($2::uuid[]) AND approval_status <> 'rejected'
          AND start_datetime < $4 AND end_datetime > $3 ORDER BY start_datetime`,
      tenantId, chairIds, from, to,
    );
    return rows.map((r) => ({
      id: r.id as string, chairId: r.resource_id as string, blockType: r.block_type as string,
      startTime: r.start_datetime as Date, endTime: r.end_datetime as Date, reason: (r.reason as string | null) ?? null,
      approvalStatus: r.approval_status as string,
    }));
  }

  /** One resource block of this tenant, or null. */
  async resourceBlock(tenantId: string, id: string): Promise<{ id: string; resourceType: string; resourceId: string; blockType: string } | null> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      'SELECT id, resource_type, resource_id, block_type FROM public.resource_blocks WHERE id = $1::uuid AND tenant_id = $2::uuid', id, tenantId,
    );
    const r = rows[0];
    return r ? { id: r.id as string, resourceType: r.resource_type as string, resourceId: r.resource_id as string, blockType: r.block_type as string } : null;
  }

  /** Working hours of these chairs on a weekday (0 = Sunday) and date. */
  async chairHours(tenantId: string, chairIds: string[], weekday: number | null, date: string | null): Promise<Array<{
    id: string; chairId: string; dayOfWeek: number; startTime: string; endTime: string; isAvailable: boolean;
  }>> {
    if (!chairIds.length) return [];
    const params: unknown[] = [tenantId, chairIds];
    let where = '';
    if (weekday !== null) { params.push(weekday); where += ` AND day_of_week = $${params.length}`; }
    if (date !== null) {
      params.push(date);
      where += ` AND effective_from <= $${params.length}::date AND (effective_to IS NULL OR effective_to >= $${params.length}::date)`;
    }
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT id, space_id, day_of_week, start_time, end_time, is_available FROM public.space_schedules
        WHERE tenant_id = $1::uuid AND space_id = ANY($2::uuid[])${where} ORDER BY day_of_week, start_time`,
      ...params,
    );
    return rows.map((r) => ({
      id: r.id as string, chairId: r.space_id as string, dayOfWeek: Number(r.day_of_week),
      startTime: String(r.start_time).slice(0, 5), endTime: String(r.end_time).slice(0, 5), isAvailable: !!r.is_available,
    }));
  }

  /** One core appointment of this tenant (404 otherwise). */
  async appointment(tenantId: string, id: string): Promise<{
    id: string; patientId: string; facilityId: string; status: string; startTime: Date; endTime: Date; linkedEncounterId: string | null; staffId: string | null; staffName: string | null;
  }> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      'SELECT id, patient_id, facility_id, status, start_time, end_time, linked_encounter_id, staff_id, staff_display_name FROM public.appointments WHERE id = $1::uuid AND tenant_id = $2::uuid',
      id, tenantId,
    );
    const r = rows[0];
    if (!r) throw new NotFoundException('Appointment not found');
    return {
      id: r.id as string, patientId: r.patient_id as string, facilityId: r.facility_id as string, status: r.status as string,
      startTime: r.start_time as Date, endTime: r.end_time as Date, linkedEncounterId: (r.linked_encounter_id as string | null) ?? null,
      staffId: (r.staff_id as string | null) ?? null, staffName: (r.staff_display_name as string | null) ?? null,
    };
  }

  /** Status of core appointments by id. */
  async appointmentStatuses(tenantId: string, ids: string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string; status: string }>>(
      'SELECT id, status FROM public.appointments WHERE tenant_id = $1::uuid AND id = ANY($2::uuid[])', tenantId, ids,
    );
    return new Map(rows.map((r) => [r.id, r.status]));
  }

  /** Checks the encounter exists in this tenant and belongs to the patient; 400 otherwise. */
  async assertEncounterOfPatient(tenantId: string, patientId: string, encounterId: string): Promise<{ encounterType: string | null }> {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ patient_id: string; encounter_type: string | null }>>(
      'SELECT patient_id, encounter_type FROM public.encounters WHERE id = $1::uuid AND tenant_id = $2::uuid',
      encounterId, tenantId,
    );
    const r = rows[0];
    if (!r || r.patient_id !== patientId) throw new BadRequestException('encounterId does not belong to this patient');
    return { encounterType: r.encounter_type };
  }
}

export interface CoreMedication {
  id: string;
  medicationName: string;
  genericName: string | null;
  brandName: string | null;
  code: string;
  codeSystem: 'local' | 'NDC';
  dosageForm: string;
  strength: string | null;
  route: string | null;
  drugClass: string | null;
  controlledSubstance: boolean;
  defaultFrequency: string | null;
  defaultDuration: string | null;
  contraindications: string[];
  interactions: string[];
}

/** A core consent template; title, description, content and legal text are { lang: text } maps. */
export interface CoreConsentTemplate {
  templateCode: string;
  consentType: string;
  title: unknown;
  description: unknown;
  content: unknown;
  legalText: unknown;
  requiresWitness: boolean;
  version: number;
  metadata: Record<string, unknown>;
}

export interface CoreChairAppointment {
  id: string;
  patientId: string;
  patientName: string;
  mrn: string;
  ageYears: number | null;
  facilityId: string;
  staffId: string | null;
  staffName: string | null;
  appointmentType: string;
  status: string;
  startTime: Date;
  endTime: Date;
  preparationStart: Date | null;
  cleanupEnd: Date | null;
  chairId: string;
  notes: string | null;
  linkedEncounterId: string | null;
  cancellationReason: string | null;
}
