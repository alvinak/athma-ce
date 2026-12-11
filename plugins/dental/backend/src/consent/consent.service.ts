import { createHash, randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';
import { BadRequestException, Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@zeal/database-clinical';
import { CoreApiClient, type CallerHeaders } from '../common/core-api.client';
import { CoreQueries, type CoreConsentTemplate } from '../common/core-queries';
import { DentalSettings } from '../common/dental-settings';
import { requireUuid, rule, tenantId, userId } from '../common/request';
import { toCamel } from '../common/sql';
import { CONSENT_LANGUAGES, consentText, localized, validateSigner } from '../rules/consent';

export const MAX_SIGNATURE_BYTES = 512 * 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export interface SignatureFile { buffer: Buffer; size: number; mimetype: string }

export interface DentalConsentRecord {
  id: string; patientId: string; patientConsentId: string | null; planId: string | null; encounterId: string | null;
  templateCode: string; templateVersion: number; consentType: string; language: string; title: string;
  procedureCodes: string[]; contentHash: string; photoUseConsent: boolean;
  signer: 'patient' | 'guardian'; guardianName: string | null; guardianRelation: string | null; guardianIdNumber: string | null;
  witnessStaffId: string | null; status: 'granted' | 'revoked'; revokedAt: string | null; revokedBy: string | null; revokeReason: string | null;
  capturedBy: string | null; capturedAt: string;
  signatureUrl: string; witnessSignatureUrl: string | null;
}

const COLUMNS = `id, patient_id, patient_consent_id, plan_id, encounter_id, template_code, template_version, consent_type, language, title,
  procedure_codes, content_hash, photo_use_consent, signer, guardian_name, guardian_relation, guardian_id_number, witness_staff_id,
  signature_path, witness_signature_path, status, revoked_at, revoked_by, revoke_reason, captured_by, captured_at`;

/**
 * Dental consent capture. Templates are core consent templates (seeded per
 * procedure family and named by the catalogue's consent_template_code). A
 * capture stores the signature images in core storage, creates the core patient
 * consent (linked to this record, so it supersedes nothing else) and keeps what
 * was signed: template version, language, procedures, photo-use choice and a
 * SHA-256 of the exact wording.
 */
@Injectable()
export class ConsentService {
  private readonly logger = new Logger('DentalConsent');
  private readonly basePath = process.env.STORAGE_BASE_PATH || path.resolve(process.cwd(), 'uploads');
  private readonly baseUrl = (process.env.STORAGE_BASE_URL || '/api/v1/files').replace(/\/+$/, '');

  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreQueries,
    private readonly api: CoreApiClient,
    private readonly settings: DentalSettings,
  ) {}

  /**
   * Dental consent templates (those the catalogue points to). With `planId`,
   * only the templates the plan's open items need, each with its procedure codes
   * and whether a granted consent for it already exists on the plan.
   */
  async templates(q: { planId?: string; language?: string }) {
    const language = this.language(q.language);
    const codes = await this.prisma.$queryRawUnsafe<Array<{ consent_template_code: string; codes: string[] }>>(
      `SELECT consent_template_code, ARRAY_AGG(DISTINCT code ORDER BY code) AS codes FROM plugin_dental.procedure_catalog
        WHERE tenant_id = $1::uuid AND consent_template_code IS NOT NULL GROUP BY consent_template_code`,
      tenantId(),
    );
    let needed: Map<string, string[]> | null = null;
    let captured = new Set<string>();
    if (q.planId) {
      const planId = requireUuid(q.planId, 'planId');
      const rows = await this.prisma.$queryRawUnsafe<Array<{ template: string; code: string }>>(
        `SELECT c.consent_template_code AS template, i.code FROM plugin_dental.treatment_plan_items i
           JOIN plugin_dental.procedure_catalog c ON c.id = i.catalog_id AND c.tenant_id = i.tenant_id
          WHERE i.plan_id = $1::uuid AND i.tenant_id = $2::uuid AND c.consent_template_code IS NOT NULL
            AND i.status IN ('proposed', 'accepted', 'deferred', 'ordered')`,
        planId, tenantId(),
      );
      needed = new Map();
      for (const r of rows) needed.set(r.template, [...new Set([...(needed.get(r.template) ?? []), r.code])].sort());
      const done = await this.prisma.$queryRawUnsafe<Array<{ template_code: string }>>(
        `SELECT DISTINCT template_code FROM plugin_dental.consent_records WHERE plan_id = $1::uuid AND tenant_id = $2::uuid AND status = 'granted'`,
        planId, tenantId(),
      );
      captured = new Set(done.map((d) => d.template_code));
    }
    const wanted = needed ? [...needed.keys()] : codes.map((c) => c.consent_template_code);
    const templates = wanted.length ? await this.core.consentTemplates(tenantId(), wanted) : [];
    const byCode = new Map(codes.map((c) => [c.consent_template_code, c.codes]));
    const missing = wanted.filter((w) => !templates.some((t) => t.templateCode === w));
    return {
      templates: templates.map((t) => ({
        ...this.render(t, language),
        catalogCodes: byCode.get(t.templateCode) ?? [],
        planProcedureCodes: needed?.get(t.templateCode) ?? null,
        capturedForPlan: captured.has(t.templateCode),
      })),
      missingTemplates: missing,
    };
  }

  async list(patientId: string, q: { planId?: string }) {
    await this.core.getPatient(tenantId(), patientId);
    const params: unknown[] = [tenantId(), patientId];
    let where = 'tenant_id = $1::uuid AND patient_id = $2::uuid';
    if (q.planId) { params.push(requireUuid(q.planId, 'planId')); where += ' AND plan_id = $3::uuid'; }
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${COLUMNS} FROM plugin_dental.consent_records WHERE ${where} ORDER BY captured_at DESC LIMIT 200`, ...params,
    );
    return rows.map((r) => this.out(r));
  }

  async get(id: string) {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${COLUMNS} FROM plugin_dental.consent_records WHERE id = $1::uuid AND tenant_id = $2::uuid`, id, tenantId(),
    );
    if (!rows[0]) throw new NotFoundException('Consent not found');
    const record = this.out(rows[0]);
    const [template] = await this.core.consentTemplates(tenantId(), [record.templateCode]);
    return { ...record, template: template ? this.render(template, record.language) : null };
  }

  async capture(
    patientId: string,
    body: Record<string, unknown>,
    files: { signature?: SignatureFile[]; witnessSignature?: SignatureFile[] },
    caller: CallerHeaders,
  ) {
    const patient = await this.core.getPatient(tenantId(), patientId);
    const minorAge = await this.settings.minorAgeYears(tenantId(), caller.facilityId);
    const signer = rule(() => validateSigner(body ?? {}, patient.dateOfBirth, minorAge));
    const templateCode = String(body?.templateCode ?? '').trim();
    if (!templateCode) throw new BadRequestException('templateCode is required');
    const [template] = await this.core.consentTemplates(tenantId(), [templateCode]);
    if (!template) throw new BadRequestException(`No active consent template ${templateCode}`);
    const language = this.language(body?.language);
    const rendered = this.render(template, language);
    if (!rendered.content) throw new BadRequestException(`Template ${templateCode} has no text`);

    let planId: string | null = null;
    if (body?.planId) {
      planId = requireUuid(body.planId, 'planId');
      const rows = await this.prisma.$queryRawUnsafe<Array<{ patient_id: string; status: string }>>(
        'SELECT patient_id, status FROM plugin_dental.treatment_plans WHERE id = $1::uuid AND tenant_id = $2::uuid', planId, tenantId(),
      );
      if (!rows[0] || rows[0].patient_id !== patientId) throw new BadRequestException('planId is not a plan of this patient');
      if (['superseded', 'cancelled'].includes(rows[0].status)) throw new BadRequestException(`The plan is ${rows[0].status}`);
    }
    let encounterId: string | null = null;
    if (body?.encounterId) {
      encounterId = requireUuid(body.encounterId, 'encounterId');
      await this.core.getEncounterOfPatient(tenantId(), patientId, encounterId);
    }
    const procedureCodes = await this.procedureCodes(body?.procedureCodes, templateCode, planId);
    const photoUse = body?.photoUseConsent === true || body?.photoUseConsent === 'true';

    const witnessStaffId = body?.witnessStaffId ? requireUuid(body.witnessStaffId, 'witnessStaffId') : null;
    const signature = this.png(files?.signature?.[0], 'signature');
    if (!signature) throw new BadRequestException('signature is required (a PNG of the signer\'s signature)');
    const witnessSignature = this.png(files?.witnessSignature?.[0], 'witnessSignature');
    if (template.requiresWitness && (!witnessStaffId || !witnessSignature)) {
      throw new BadRequestException(`${rendered.title} needs a witness: witnessStaffId and witnessSignature`);
    }
    if ((process.env.STORAGE_PROVIDER || 'local') !== 'local') {
      throw new InternalServerErrorException('Dental consent signatures need STORAGE_PROVIDER=local');
    }

    const id = randomUUID();
    const contentHash = createHash('sha256').update(consentText({
      templateCode, version: template.version, language: rendered.language, title: rendered.title, content: rendered.content,
      legalText: rendered.legalText, procedures: procedureCodes, photoUse,
    })).digest('hex');
    const dir = `plugin-dental/${tenantId()}/${patientId}/consents`;
    const signaturePath = `${dir}/${id}-signature.png`;
    const witnessPath = witnessSignature ? `${dir}/${id}-witness.png` : null;
    const written: string[] = [];
    let coreConsentId: string | null = null;
    try {
      await this.write(signaturePath, signature, written);
      if (witnessPath && witnessSignature) await this.write(witnessPath, witnessSignature, written);
      const core = await this.api.request<{ id: string }>(caller, 'POST', `/patients/${patientId}/consents`, {
        consentType: template.consentType,
        purpose: rendered.title,
        description: procedureCodes.length ? `Procedures: ${procedureCodes.join(', ')}` : rendered.title,
        captureMethod: 'digital_signature',
        signatureUrl: `${this.baseUrl}/${signaturePath}`,
        witnessedBy: witnessStaffId ?? undefined,
        witnessSignatureUrl: witnessPath ? `${this.baseUrl}/${witnessPath}` : undefined,
        linkedEntityType: 'procedure',
        linkedEntityId: id,
        metadata: {
          plugin: 'dental', dentalConsentId: id, templateCode, templateVersion: template.version, language: rendered.language,
          contentHash, procedureCodes, photoUseConsent: photoUse, signer: signer.signer, guardianName: signer.guardianName,
          guardianRelation: signer.guardianRelation, planId,
        },
      });
      coreConsentId = core?.id ?? null;
      await this.prisma.$executeRawUnsafe(
        `INSERT INTO plugin_dental.consent_records
           (id, tenant_id, patient_id, patient_consent_id, plan_id, encounter_id, template_code, template_version, consent_type, language,
            title, procedure_codes, content_hash, photo_use_consent, signer, guardian_name, guardian_relation, guardian_id_number,
            witness_staff_id, signature_path, witness_signature_path, status, captured_by, captured_at, updated_at)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid, $7, $8, $9, $10, $11, $12::text[], $13, $14, $15, $16, $17, $18,
                 $19::uuid, $20, $21, 'granted', $22::uuid, NOW(), NOW())`,
        id, tenantId(), patientId, coreConsentId, planId, encounterId, templateCode, template.version, template.consentType, rendered.language,
        rendered.title, procedureCodes, contentHash, photoUse, signer.signer, signer.guardianName, signer.guardianRelation,
        signer.guardianIdNumber, witnessStaffId, signaturePath, witnessPath, userId(),
      );
    } catch (err) {
      if (coreConsentId) {
        await this.api.request(caller, 'POST', `/patients/${patientId}/consents/${coreConsentId}/revoke`, {
          reason: 'Dental consent record could not be saved', revocationMethod: 'in_person',
        }).catch((e) => this.logger.error(`Could not revoke core consent ${coreConsentId}: ${(e as Error).message}`));
      }
      await Promise.all(written.map((f) => fs.unlink(f).catch(() => undefined)));
      throw err;
    }
    return this.get(id);
  }

  async revoke(id: string, reasonRaw: unknown, caller: CallerHeaders) {
    const record = await this.get(id);
    if (record.status !== 'granted') throw new BadRequestException('The consent is already revoked');
    const reason = reasonRaw ? String(reasonRaw).trim().slice(0, 1000) : '';
    if (!reason) throw new BadRequestException('A reason is required');
    if (record.patientConsentId) {
      const status = await this.core.patientConsentStatus(tenantId(), record.patientConsentId);
      if (status && status !== 'revoked') {
        await this.api.request(caller, 'POST', `/patients/${record.patientId}/consents/${record.patientConsentId}/revoke`, {
          reason, revocationMethod: 'in_person',
        });
      }
    }
    await this.prisma.$executeRawUnsafe(
      `UPDATE plugin_dental.consent_records SET status = 'revoked', revoked_at = NOW(), revoked_by = $3::uuid, revoke_reason = $4, updated_at = NOW()
        WHERE id = $1::uuid AND tenant_id = $2::uuid AND status = 'granted'`,
      id, tenantId(), userId(), reason,
    );
    return this.get(id);
  }

  // ─── Helpers ───────────────────────────────────────────────────────────────

  private render(t: CoreConsentTemplate, language: string) {
    const content = localized(t.content, language);
    const used = content && (t.content as Record<string, string>)?.[language] ? language : 'en';
    return {
      templateCode: t.templateCode, consentType: t.consentType, version: t.version, requiresWitness: t.requiresWitness,
      language: used, title: localized(t.title, used), description: localized(t.description, used),
      content: localized(t.content, used), legalText: localized(t.legalText, used),
      languages: Object.keys((t.content ?? {}) as Record<string, string>),
    };
  }

  private language(raw: unknown): string {
    const l = String(raw ?? 'en').trim().toLowerCase();
    if (!(CONSENT_LANGUAGES as readonly string[]).includes(l)) throw new BadRequestException(`language must be one of ${CONSENT_LANGUAGES.join(', ')}`);
    return l;
  }

  /** Codes signed for: given (comma list or array) or, with a plan, the plan's codes for this template. */
  private async procedureCodes(raw: unknown, templateCode: string, planId: string | null): Promise<string[]> {
    const given = (Array.isArray(raw) ? raw : String(raw ?? '').split(',')).map((c) => String(c).trim().toUpperCase()).filter(Boolean);
    const allowed = await this.prisma.$queryRawUnsafe<Array<{ code: string }>>(
      `SELECT code FROM plugin_dental.procedure_catalog WHERE tenant_id = $1::uuid AND consent_template_code = $2`, tenantId(), templateCode,
    );
    const allowedSet = new Set(allowed.map((a) => a.code));
    if (given.length === 0 && planId) {
      const rows = await this.prisma.$queryRawUnsafe<Array<{ code: string }>>(
        `SELECT DISTINCT i.code FROM plugin_dental.treatment_plan_items i
          WHERE i.plan_id = $1::uuid AND i.tenant_id = $2::uuid AND i.status IN ('proposed', 'accepted', 'deferred', 'ordered')`,
        planId, tenantId(),
      );
      return rows.map((r) => r.code).filter((c) => allowedSet.has(c)).sort();
    }
    const bad = given.filter((c) => !allowedSet.has(c));
    if (bad.length) throw new BadRequestException(`${bad.join(', ')} not covered by consent template ${templateCode}`);
    return [...new Set(given)].sort();
  }

  private png(file: SignatureFile | undefined, field: string): Buffer | null {
    if (!file) return null;
    if (file.size > MAX_SIGNATURE_BYTES) throw new BadRequestException(`${field} is larger than 512 KB`);
    if (file.buffer.length < 8 || !file.buffer.subarray(0, 8).equals(PNG_MAGIC)) throw new BadRequestException(`${field} must be a PNG image`);
    return file.buffer;
  }

  private async write(relative: string, data: Buffer, written: string[]) {
    const target = path.resolve(this.basePath, relative);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, data, { flag: 'wx' });
    written.push(target);
  }

  private out(r: Record<string, unknown>): DentalConsentRecord {
    const c = toCamel<Record<string, unknown>>(r);
    const { signaturePath, witnessSignaturePath, ...rest } = c;
    return {
      ...(rest as unknown as DentalConsentRecord),
      signatureUrl: `${this.baseUrl}/${signaturePath as string}`,
      witnessSignatureUrl: witnessSignaturePath ? `${this.baseUrl}/${witnessSignaturePath as string}` : null,
    };
  }
}
