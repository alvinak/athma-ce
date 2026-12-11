/**
 * Dental lab case rules: work types, shades, the status flow
 * (draft → sent → received → tried_in → fitted, with remake and cancel),
 * due dates and overdue cases. Pure: no I/O.
 */

export class LabRuleError extends Error {}

export const LAB_WORK_TYPES = [
  'crown', 'bridge', 'veneer', 'inlay_onlay', 'implant_crown', 'implant_abutment', 'post_core',
  'complete_denture', 'partial_denture', 'night_guard', 'ortho_appliance', 'retainer', 'study_model', 'other',
] as const;

/** Work that can be made for the whole mouth or an arch, so teeth are optional. */
const WHOLE_MOUTH_WORK = new Set(['complete_denture', 'partial_denture', 'night_guard', 'ortho_appliance', 'retainer', 'study_model', 'other']);

export const LAB_MATERIALS = [
  'zirconia', 'lithium_disilicate', 'pfm', 'full_metal', 'gold', 'composite', 'acrylic', 'cobalt_chrome', 'flexible', 'titanium', 'other',
] as const;

/** VITA classical shades plus bleach shades. */
export const LAB_SHADES = [
  'A1', 'A2', 'A3', 'A3.5', 'A4', 'B1', 'B2', 'B3', 'B4', 'C1', 'C2', 'C3', 'C4', 'D2', 'D3', 'D4', 'BL1', 'BL2', 'BL3', 'BL4',
] as const;

export const LAB_STATUSES = ['draft', 'sent', 'received', 'tried_in', 'fitted', 'remade', 'cancelled'] as const;
export type LabStatus = (typeof LAB_STATUSES)[number];

export type LabAction = 'edit' | 'send' | 'receive' | 'try_in' | 'fit' | 'remake' | 'cancel';

const ALLOWED: Record<LabAction, LabStatus[]> = {
  edit: ['draft'],
  send: ['draft'],
  receive: ['sent'],
  try_in: ['received'],
  fit: ['received', 'tried_in'],
  remake: ['received', 'tried_in'],
  cancel: ['draft', 'sent'],
};

const NEXT: Partial<Record<LabAction, LabStatus>> = {
  send: 'sent', receive: 'received', try_in: 'tried_in', fit: 'fitted', remake: 'remade', cancel: 'cancelled',
};

const VERB: Record<LabAction, string> = {
  edit: 'edited', send: 'sent', receive: 'received', try_in: 'tried in', fit: 'fitted', remake: 'sent for a remake', cancel: 'cancelled',
};

/** Throws unless the action is allowed in this status; returns the new status (edit keeps it). */
export function labTransition(status: string, action: LabAction): LabStatus {
  if (!(ALLOWED[action] as string[]).includes(status)) {
    throw new LabRuleError(`A ${status.replace('_', ' ')} lab case cannot be ${VERB[action]}`);
  }
  return NEXT[action] ?? (status as LabStatus);
}

/** Actions open to a case in this status, for the UI. */
export function labActions(status: string): LabAction[] {
  return (Object.keys(ALLOWED) as LabAction[]).filter((a) => (ALLOWED[a] as string[]).includes(status));
}

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** YYYY-MM-DD `days` after a date (calendar days). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** A sent case past its due date. */
export function isOverdue(status: string, dueDate: string | null, today: string): boolean {
  return status === 'sent' && !!dueDate && dueDate < today;
}

export function caseNumber(year: number, seq: number): string {
  return `LC-${year}-${String(seq).padStart(5, '0')}`;
}

export interface LabCaseFields {
  workType: string;
  teeth: number[];
  shade: string | null;
  material: string | null;
  instructions: string | null;
  dueDate: string | null;
  labFeeMinor: number;
}

/**
 * Validates the editable fields of a case. `partial` validates only the keys
 * present (for PATCH). Teeth must be valid FDI permanent or primary teeth;
 * tooth-borne work needs at least one.
 */
export function validateLabFields(input: Record<string, unknown>, partial = false): Partial<LabCaseFields> {
  const out: Partial<LabCaseFields> = {};
  const has = (k: string) => !partial || k in input;

  if (has('workType')) {
    const w = String(input.workType ?? '');
    if (!(LAB_WORK_TYPES as readonly string[]).includes(w)) throw new LabRuleError(`workType must be one of ${LAB_WORK_TYPES.join(', ')}`);
    out.workType = w;
  }
  if (has('teeth')) {
    const raw = input.teeth ?? [];
    if (!Array.isArray(raw)) throw new LabRuleError('teeth must be a list');
    const teeth = [...new Set(raw.map(Number))].sort((a, b) => a - b);
    for (const t of teeth) {
      const q = Math.floor(t / 10); const p = t % 10;
      const ok = Number.isInteger(t) && ((q >= 1 && q <= 4 && p >= 1 && p <= 8) || (q >= 5 && q <= 8 && p >= 1 && p <= 5));
      if (!ok) throw new LabRuleError(`Not an FDI tooth: ${t}`);
    }
    if (teeth.length > 32) throw new LabRuleError('Too many teeth');
    out.teeth = teeth;
  }
  const work = out.workType ?? (typeof input.workType === 'string' ? input.workType : undefined);
  if (!partial && work && !WHOLE_MOUTH_WORK.has(work) && (out.teeth ?? []).length === 0) {
    const name = work.replace(/_/g, ' ');
    throw new LabRuleError(`${/^[aeiou]/.test(name) ? 'An' : 'A'} ${name} needs at least one tooth`);
  }
  if (has('shade')) {
    const v = input.shade === undefined || input.shade === null || input.shade === '' ? null : String(input.shade).toUpperCase();
    if (v !== null && !(LAB_SHADES as readonly string[]).includes(v)) throw new LabRuleError(`Unknown shade ${v}`);
    out.shade = v;
  }
  if (has('material')) {
    const v = input.material === undefined || input.material === null || input.material === '' ? null : String(input.material);
    if (v !== null && !(LAB_MATERIALS as readonly string[]).includes(v)) throw new LabRuleError(`material must be one of ${LAB_MATERIALS.join(', ')}`);
    out.material = v;
  }
  if (has('instructions')) {
    const v = input.instructions === undefined || input.instructions === null ? '' : String(input.instructions).trim();
    if (v.length > 2000) throw new LabRuleError('Instructions are at most 2000 characters');
    out.instructions = v || null;
  }
  if (has('dueDate')) {
    const v = input.dueDate === undefined || input.dueDate === null || input.dueDate === '' ? null : String(input.dueDate);
    if (v !== null && !isDate(v)) throw new LabRuleError('dueDate must be YYYY-MM-DD');
    out.dueDate = v;
  }
  if (has('labFeeMinor')) {
    const v = input.labFeeMinor === undefined || input.labFeeMinor === null || input.labFeeMinor === '' ? 0 : Number(input.labFeeMinor);
    if (!Number.isInteger(v) || v < 0 || v > 100_000_000) throw new LabRuleError('labFeeMinor must be a whole number ≥ 0');
    out.labFeeMinor = v;
  }
  return out;
}
