import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';
import { BadRequestException, Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@zeal/database-clinical';
import { CoreQueries } from '../common/core-queries';
import { requireUuid, rule, tenantId, userId } from '../common/request';
import { toCamel } from '../common/sql';
import { assertFdi } from '../rules/tooth-numbering';
import { IMAGE_MODALITIES, PREVIEWABLE, acceptedFile, parseTeeth, validateImageMeta, type ImageModality } from '../rules/images';

export interface DentalImage {
  id: string;
  patientId: string;
  encounterId: string | null;
  modality: ImageModality;
  teeth: number[];
  takenAt: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  doseValue: number | null;
  doseUnit: string | null;
  notes: string | null;
  status: 'active' | 'entered_in_error';
  statusReason: string | null;
  uploadedBy: string | null;
  createdAt: string;
  /** Core file URL (GET with the usual Authorization and x-tenant-id headers). */
  url: string;
  previewable: boolean;
}

const COLUMNS = `id, patient_id, encounter_id, modality, teeth, taken_at, file_path, file_name, mime_type, size_bytes::float8 AS size_bytes,
  dose_value::float8 AS dose_value, dose_unit, notes, status, status_reason, uploaded_by, created_at`;

/** Uploaded file as multer (disk storage) hands it over. */
export interface UploadedDiskFile {
  originalname: string;
  size: number;
  path: string;
}

/**
 * Dental images. Files go to core storage's directory (STORAGE_BASE_PATH,
 * the same local store core's StorageService uses) under
 * plugin-dental/<tenantId>/<patientId>/, the layout core's GET /files serves
 * only to the same tenant. Images are never deleted: a wrong upload is marked
 * entered in error and hidden from lists.
 */
@Injectable()
export class ImagesService {
  private readonly logger = new Logger('DentalImages');
  private readonly basePath = process.env.STORAGE_BASE_PATH || path.resolve(process.cwd(), 'uploads');
  private readonly baseUrl = (process.env.STORAGE_BASE_URL || '/api/v1/files').replace(/\/+$/, '');

  constructor(private readonly prisma: PrismaService, private readonly core: CoreQueries) {}

  private shape(r: Record<string, unknown>): DentalImage {
    const img = toCamel<DentalImage & { filePath: string }>(r);
    const { filePath, ...rest } = img;
    return { ...rest, url: `${this.baseUrl}/${filePath}`, previewable: PREVIEWABLE.has(img.mimeType) };
  }

  async list(patientId: string, q: { tooth?: string; modality?: string; encounterId?: string; includeErrors?: string }): Promise<DentalImage[]> {
    await this.core.getPatient(tenantId(), patientId);
    const params: unknown[] = [tenantId(), patientId];
    const where = ['tenant_id = $1::uuid', 'patient_id = $2::uuid'];
    if (q.includeErrors !== 'true') where.push(`status = 'active'`);
    if (q.tooth) { params.push(rule(() => assertFdi(q.tooth))); where.push(`$${params.length} = ANY(teeth)`); }
    if (q.modality) {
      if (!(IMAGE_MODALITIES as readonly string[]).includes(q.modality)) throw new BadRequestException(`modality must be one of ${IMAGE_MODALITIES.join(', ')}`);
      params.push(q.modality); where.push(`modality = $${params.length}`);
    }
    if (q.encounterId) { params.push(requireUuid(q.encounterId, 'encounterId')); where.push(`encounter_id = $${params.length}::uuid`); }
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${COLUMNS} FROM plugin_dental.images WHERE ${where.join(' AND ')} ORDER BY taken_at DESC, created_at DESC LIMIT 500`,
      ...params,
    );
    return rows.map((r) => this.shape(r));
  }

  async get(id: string): Promise<DentalImage> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${COLUMNS} FROM plugin_dental.images WHERE id = $1::uuid AND tenant_id = $2::uuid`, id, tenantId(),
    );
    if (!rows[0]) throw new NotFoundException('Image not found');
    return this.shape(rows[0]);
  }

  async upload(patientId: string, file: UploadedDiskFile | undefined, body: Record<string, unknown>): Promise<DentalImage> {
    try {
      if (!file) throw new BadRequestException('file is required (multipart field "file")');
      if ((process.env.STORAGE_PROVIDER || 'local') !== 'local') {
        throw new InternalServerErrorException('Dental images need STORAGE_PROVIDER=local');
      }
      await this.core.getPatient(tenantId(), patientId);
      const { extension, mimeType } = rule(() => acceptedFile(file.originalname, file.size));
      const meta = rule(() => validateImageMeta(body));
      const encounterId = body?.encounterId ? requireUuid(body.encounterId, 'encounterId') : null;
      if (encounterId) await this.core.assertEncounterOfPatient(tenantId(), patientId, encounterId);

      const relative = path.posix.join('plugin-dental', tenantId(), patientId, `${randomUUID()}${extension}`);
      const target = path.resolve(this.basePath, relative);
      await fs.mkdir(path.dirname(target), { recursive: true });
      // copy + unlink rather than rename: the temp dir may be on another volume.
      await fs.copyFile(file.path, target);
      const fileName = path.basename(String(file.originalname)).slice(0, 255);
      try {
        const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
          `INSERT INTO plugin_dental.images
             (id, tenant_id, patient_id, encounter_id, modality, teeth, taken_at, file_path, file_name, mime_type, size_bytes,
              dose_value, dose_unit, notes, status, uploaded_by, created_at, updated_at)
           VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4, $5::smallint[], $6, $7, $8, $9, $10, $11, $12, $13, 'active', $14::uuid, NOW(), NOW())
           RETURNING id`,
          tenantId(), patientId, encounterId, meta.modality, meta.teeth, meta.takenAt, relative, fileName, mimeType, file.size,
          meta.doseValue, meta.doseUnit, meta.notes, userId(),
        );
        return this.get(rows[0]!.id);
      } catch (err) {
        await fs.unlink(target).catch(() => undefined);
        throw err;
      }
    } finally {
      if (file?.path) await fs.unlink(file.path).catch(() => undefined);
    }
  }

  /** Modality, teeth, time taken, dose and notes can be corrected. */
  async update(id: string, body: Record<string, unknown>): Promise<DentalImage> {
    const current = await this.get(id);
    if (current.status !== 'active') throw new BadRequestException('This image was entered in error');
    const meta = rule(() => validateImageMeta({
      modality: body?.modality ?? current.modality,
      teeth: body?.teeth !== undefined ? body.teeth : current.teeth,
      takenAt: body?.takenAt ?? current.takenAt,
      doseValue: body?.doseValue !== undefined ? body.doseValue : current.doseValue,
      doseUnit: body?.doseUnit ?? current.doseUnit ?? undefined,
      notes: body?.notes !== undefined ? body.notes : current.notes,
    }));
    await this.prisma.$executeRawUnsafe(
      `UPDATE plugin_dental.images SET modality = $3, teeth = $4::smallint[], taken_at = $5, dose_value = $6, dose_unit = $7, notes = $8, updated_at = NOW()
        WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      id, tenantId(), meta.modality, parseTeeth(meta.teeth), meta.takenAt, meta.doseValue, meta.doseUnit, meta.notes,
    );
    return this.get(id);
  }

  async enteredInError(id: string, reasonRaw: unknown): Promise<DentalImage> {
    const current = await this.get(id);
    if (current.status !== 'active') throw new BadRequestException('Already entered in error');
    const reason = reasonRaw ? String(reasonRaw).trim().slice(0, 1000) : '';
    if (!reason) throw new BadRequestException('A reason is required');
    await this.prisma.$executeRawUnsafe(
      `UPDATE plugin_dental.images SET status = 'entered_in_error', status_reason = $3, updated_at = NOW() WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      id, tenantId(), reason,
    );
    this.logger.log(`Image ${id} marked entered in error by ${userId() ?? 'unknown'}`);
    return this.get(id);
  }
}
