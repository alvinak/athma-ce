/**
 * Dental images: modalities, accepted file types, size limit and metadata
 * validation. Pure, no I/O.
 */
import { assertFdi } from './tooth-numbering';

export class ImageRuleError extends Error {}

export const IMAGE_MODALITIES = [
  'periapical', 'bitewing', 'opg', 'cephalometric', 'cbct', 'intraoral_photo', 'extraoral_photo', 'scan_3d', 'other',
] as const;
export type ImageModality = (typeof IMAGE_MODALITIES)[number];

/** Modalities that use ionising radiation, for which a dose can be recorded. */
export const RADIOGRAPHIC: ReadonlySet<ImageModality> = new Set(['periapical', 'bitewing', 'opg', 'cephalometric', 'cbct']);

export const MAX_IMAGE_BYTES = 200 * 1024 * 1024;

/** File extension → MIME type accepted for upload. DICOM, STL/PLY and ZIP (CBCT volumes) are stored, not previewed. */
export const ACCEPTED_FILES: Readonly<Record<string, string>> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.dcm': 'application/dicom',
  '.stl': 'model/stl',
  '.ply': 'model/ply',
  '.zip': 'application/zip',
  '.pdf': 'application/pdf',
};

export const PREVIEWABLE = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** The canonical MIME type for a file name, or an error when the type is not accepted. */
export function acceptedFile(fileName: string, size: number): { extension: string; mimeType: string } {
  const m = /\.[A-Za-z0-9]+$/.exec(fileName ?? '');
  const extension = (m?.[0] ?? '').toLowerCase();
  const mimeType = ACCEPTED_FILES[extension];
  if (!mimeType) {
    throw new ImageRuleError(`File type ${extension || '(none)'} is not accepted. Accepted: ${Object.keys(ACCEPTED_FILES).join(', ')}`);
  }
  if (!Number.isFinite(size) || size <= 0) throw new ImageRuleError('The file is empty');
  if (size > MAX_IMAGE_BYTES) throw new ImageRuleError('The file is larger than 200 MB');
  return { extension, mimeType };
}

export interface ImageMeta {
  modality: ImageModality;
  teeth: number[];
  takenAt: Date;
  doseValue: number | null;
  doseUnit: string | null;
  notes: string | null;
}

/** Teeth from an array or a comma/space-separated string (multipart forms send strings). */
export function parseTeeth(raw: unknown): number[] {
  const list = raw === undefined || raw === null || raw === ''
    ? []
    : Array.isArray(raw) ? raw : String(raw).split(/[\s,]+/).filter(Boolean);
  let teeth: number[];
  try {
    teeth = list.map((t) => assertFdi(t));
  } catch (e) {
    throw new ImageRuleError((e as Error).message);
  }
  return [...new Set(teeth)].sort((a, b) => a - b);
}

/**
 * Image metadata. `takenAt` defaults to now and cannot be in the future
 * (5 minutes tolerance). A dose is only recorded for radiographs.
 */
export function validateImageMeta(input: Record<string, unknown>, now: Date = new Date()): ImageMeta {
  const modality = String(input.modality ?? '') as ImageModality;
  if (!IMAGE_MODALITIES.includes(modality)) throw new ImageRuleError(`modality must be one of ${IMAGE_MODALITIES.join(', ')}`);
  const takenAt = input.takenAt ? new Date(String(input.takenAt)) : now;
  if (Number.isNaN(takenAt.getTime())) throw new ImageRuleError('takenAt must be an ISO date-time');
  if (takenAt.getTime() > now.getTime() + 5 * 60_000) throw new ImageRuleError('takenAt cannot be in the future');
  let doseValue: number | null = null;
  let doseUnit: string | null = null;
  if (input.doseValue !== undefined && input.doseValue !== null && input.doseValue !== '') {
    if (!RADIOGRAPHIC.has(modality)) throw new ImageRuleError('A radiation dose applies to radiographs only');
    doseValue = Number(input.doseValue);
    if (!Number.isFinite(doseValue) || doseValue < 0 || doseValue > 100000) throw new ImageRuleError('doseValue must be a number from 0 to 100000');
    doseUnit = String(input.doseUnit ?? 'uSv');
    if (!['uSv', 'mGy', 'mGy·cm²'].includes(doseUnit)) throw new ImageRuleError('doseUnit must be uSv, mGy or mGy·cm²');
  }
  const notes = input.notes === undefined || input.notes === null ? null : String(input.notes).trim().slice(0, 2000) || null;
  return { modality, teeth: parseTeeth(input.teeth), takenAt, doseValue, doseUnit, notes };
}
