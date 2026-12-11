/**
 * Dental procedure rules: where a procedure applies (its "site"), the chart
 * findings it leaves behind when completed, the findings it treats, and the
 * material/lot and endodontic canal records captured at completion.
 * Pure functions, no I/O.
 */
import { assertFdi, isMaxillary, quadrantDigit } from './tooth-numbering';
import { normalizeSurfaces } from './surfaces';
import { chartCode, type ChartEntryLike } from './tooth-state';
import type { ToothScope } from './catalog';

export class ProcedureRuleError extends Error {}

export type Arch = 'upper' | 'lower';

export interface ProcedureSite {
  teeth: number[];
  surfaces: string;
  quadrant: number | null;
  arch: Arch | null;
}

const fail = (m: string): never => { throw new ProcedureRuleError(m); };

function tooth(v: unknown): number {
  try {
    return assertFdi(v);
  } catch (e) {
    throw new ProcedureRuleError((e as Error).message);
  }
}

function teethList(v: unknown): number[] {
  const list = v === undefined || v === null ? [] : Array.isArray(v) ? v : fail('teeth must be an array of FDI tooth numbers');
  const out = list.map(tooth);
  if (new Set(out).size !== out.length) fail('A tooth is listed twice');
  if (out.length > 32) fail('At most 32 teeth');
  return out;
}

/** Quadrant 1-4 of a permanent or primary tooth (51 -> 1, 85 -> 4). */
export function quadrantNumber(fdi: number): number {
  const q = quadrantDigit(fdi);
  return q > 4 ? q - 4 : q;
}

/**
 * Checks where a procedure is done against the catalogue entry's tooth scope:
 * - tooth: one tooth; surfaces when the entry requires them
 * - surface: one tooth and at least one surface
 * - multi_tooth: one or more teeth, no surfaces
 * - quadrant: quadrant 1-4; teeth optional, all in that quadrant
 * - arch: upper or lower; teeth optional (required when the procedure charts a
 *   result, e.g. the teeth a denture replaces), all in that arch
 * - mouth: nothing
 */
export function validateProcedureSite(
  entry: { toothScope: ToothScope; requiresSurfaces: boolean; resultingCondition: string | null; name?: string },
  input: { teeth?: unknown; surfaces?: unknown; quadrant?: unknown; arch?: unknown },
): ProcedureSite {
  const teeth = teethList(input.teeth);
  const rawSurfaces = Array.isArray(input.surfaces) ? input.surfaces.map(String) : String(input.surfaces ?? '');
  const label = entry.name ?? 'This procedure';
  const noSurfaces = () => { if (String(rawSurfaces).trim()) fail(`${label} does not take surfaces`); };
  switch (entry.toothScope) {
    case 'tooth':
    case 'surface': {
      if (teeth.length !== 1) fail(`${label} is done on exactly one tooth`);
      let surfaces: string;
      try {
        surfaces = normalizeSurfaces(teeth[0]!, rawSurfaces);
      } catch (e) {
        throw new ProcedureRuleError((e as Error).message);
      }
      if ((entry.toothScope === 'surface' || entry.requiresSurfaces) && !surfaces) fail(`${label} needs at least one surface`);
      if (entry.resultingCondition && chartCode(entry.resultingCondition).surfaces === 'none' && surfaces) {
        fail(`${label} applies to the whole tooth, not to surfaces`);
      }
      return { teeth, surfaces, quadrant: null, arch: null };
    }
    case 'multi_tooth':
      noSurfaces();
      if (!teeth.length) fail(`${label} needs at least one tooth`);
      return { teeth, surfaces: '', quadrant: null, arch: null };
    case 'quadrant': {
      noSurfaces();
      const q = Number(input.quadrant ?? (teeth[0] !== undefined ? quadrantNumber(teeth[0]) : NaN));
      if (![1, 2, 3, 4].includes(q)) fail('quadrant must be 1, 2, 3 or 4');
      if (teeth.some((t) => quadrantNumber(t) !== q)) fail(`All teeth must be in quadrant ${q}`);
      return { teeth, surfaces: '', quadrant: q, arch: null };
    }
    case 'arch': {
      noSurfaces();
      const arch = String(input.arch ?? (teeth[0] !== undefined ? (isMaxillary(teeth[0]) ? 'upper' : 'lower') : ''));
      if (arch !== 'upper' && arch !== 'lower') fail('arch must be upper or lower');
      if (teeth.some((t) => (isMaxillary(t) ? 'upper' : 'lower') !== arch)) fail(`All teeth must be in the ${arch} arch`);
      if (entry.resultingCondition && !teeth.length) fail(`${label} needs the teeth it applies to, so they can be charted`);
      return { teeth, surfaces: '', quadrant: null, arch: arch as Arch };
    }
    case 'mouth':
      noSurfaces();
      if (teeth.length) fail(`${label} applies to the whole mouth; do not pick teeth`);
      return { teeth: [], surfaces: '', quadrant: null, arch: null };
    default:
      return fail(`Unknown tooth scope ${String(entry.toothScope)}`);
  }
}

/** Chart findings a completed procedure adds: its resulting condition on each tooth. */
export function completionEntries(proc: { teeth: number[]; surfaces: string; resultingCondition: string | null }): Array<{
  tooth: number; code: string; surfaces: string;
}> {
  if (!proc.resultingCondition) return [];
  const def = chartCode(proc.resultingCondition);
  return proc.teeth.map((t) => ({ tooth: t, code: def.code, surfaces: def.surfaces === 'none' ? '' : proc.surfaces }));
}

const SURFACE_RESTORATIONS = new Set(['restoration_amalgam', 'restoration_composite', 'inlay', 'onlay', 'sealant']);
const FULL_COVERAGE = new Set(['crown', 'implant_crown', 'bridge_abutment']);

const covers = (outer: string, inner: string) => inner.length > 0 && [...inner].every((s) => outer.includes(s));

/**
 * Present findings on `tooth` that a new result makes obsolete, so completion
 * can resolve them:
 * - a surface restoration resolves caries and older surface restorations
 *   whose surfaces it fully covers;
 * - a crown (or implant crown, bridge abutment) resolves caries, fractures,
 *   surface restorations and an older crown on the tooth;
 * - an extraction resolves everything still present on the tooth.
 * Anything else (root canal, implant, pontic ...) resolves nothing.
 */
export function findingsTreatedBy(
  result: { tooth: number; code: string; surfaces: string },
  present: readonly ChartEntryLike[],
): string[] {
  const onTooth = present.filter((e) => e.tooth === result.tooth && e.status === 'present');
  if (result.code === 'extracted') return onTooth.map((e) => e.id);
  if (FULL_COVERAGE.has(result.code)) {
    return onTooth
      .filter((e) => e.code === 'caries' || e.code === 'fracture' || SURFACE_RESTORATIONS.has(e.code) || FULL_COVERAGE.has(e.code))
      .map((e) => e.id);
  }
  if (SURFACE_RESTORATIONS.has(result.code)) {
    return onTooth
      .filter((e) => (e.code === 'caries' || SURFACE_RESTORATIONS.has(e.code)) && covers(result.surfaces, e.surfaces))
      .map((e) => e.id);
  }
  return [];
}

// ─── Materials and lots ─────────────────────────────────────────────────────

export const MATERIAL_KINDS = ['implant', 'abutment', 'bone_graft', 'membrane', 'restorative', 'endodontic', 'other'] as const;
export type MaterialKind = (typeof MATERIAL_KINDS)[number];

export interface MaterialInput {
  kind: MaterialKind;
  manufacturer: string | null;
  product: string;
  lotNumber: string | null;
  serialNumber: string | null;
  expiryDate: string | null; // YYYY-MM-DD
  tooth: number | null;
  notes: string | null;
}

const text = (v: unknown, max: number): string | null => {
  const s = v === undefined || v === null ? '' : String(v).trim();
  if (s.length > max) fail(`Text longer than ${max} characters`);
  return s || null;
};

/**
 * One material used in a procedure. Implants, abutments, bone grafts and
 * membranes need a lot or serial number (traceability for recalls). An
 * expired item is refused.
 */
export function validateMaterial(input: Record<string, unknown>, usedOn: Date = new Date()): MaterialInput {
  const kind = String(input.kind ?? '') as MaterialKind;
  if (!MATERIAL_KINDS.includes(kind)) fail(`material kind must be one of ${MATERIAL_KINDS.join(', ')}`);
  const product = text(input.product, 200);
  if (!product) fail('material product name is required');
  const lotNumber = text(input.lotNumber, 100);
  const serialNumber = text(input.serialNumber, 100);
  if (['implant', 'abutment', 'bone_graft', 'membrane'].includes(kind) && !lotNumber && !serialNumber) {
    fail(`${kind.replace('_', ' ')} needs a lot or serial number`);
  }
  let expiryDate: string | null = null;
  if (input.expiryDate) {
    const s = String(input.expiryDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(new Date(`${s}T00:00:00Z`).getTime())) fail('expiryDate must be YYYY-MM-DD');
    if (s < usedOn.toISOString().slice(0, 10)) fail(`${product} expired on ${s}`);
    expiryDate = s;
  }
  return {
    kind,
    manufacturer: text(input.manufacturer, 200),
    product: product!,
    lotNumber,
    serialNumber,
    expiryDate,
    tooth: input.tooth === undefined || input.tooth === null || input.tooth === '' ? null : tooth(input.tooth),
    notes: text(input.notes, 1000),
  };
}

// ─── Endodontic canals ──────────────────────────────────────────────────────

export const CANAL_NAMES = ['MB', 'MB2', 'DB', 'P', 'D', 'M', 'ML', 'DL', 'B', 'L', 'MD', 'single'] as const;
export const OBTURATION_METHODS = ['lateral_condensation', 'warm_vertical', 'single_cone', 'carrier_based', 'other'] as const;

export interface CanalInput {
  tooth: number;
  canal: string;
  workingLengthMm: number | null;
  referencePoint: string | null;
  masterApicalFile: number | null;
  taper: string | null;
  obturation: string | null;
  notes: string | null;
}

/**
 * One canal of a root canal treatment. Working length 5.0-40.0 mm in 0.5 mm
 * steps; master apical file ISO size 6-140.
 */
export function validateCanal(input: Record<string, unknown>, procedureTeeth: readonly number[]): CanalInput {
  const t = tooth(input.tooth ?? procedureTeeth[0]);
  if (!procedureTeeth.includes(t)) fail(`Canal tooth ${t} is not a tooth of this procedure`);
  const canal = String(input.canal ?? '');
  if (!(CANAL_NAMES as readonly string[]).includes(canal)) fail(`canal must be one of ${CANAL_NAMES.join(', ')}`);
  let workingLengthMm: number | null = null;
  if (input.workingLengthMm !== undefined && input.workingLengthMm !== null && input.workingLengthMm !== '') {
    const n = Number(input.workingLengthMm);
    if (!Number.isFinite(n) || n < 5 || n > 40 || Math.round(n * 2) !== n * 2) fail('workingLengthMm must be 5-40 in 0.5 mm steps');
    workingLengthMm = n;
  }
  let masterApicalFile: number | null = null;
  if (input.masterApicalFile !== undefined && input.masterApicalFile !== null && input.masterApicalFile !== '') {
    const n = Number(input.masterApicalFile);
    if (!Number.isInteger(n) || n < 6 || n > 140) fail('masterApicalFile must be an ISO size from 6 to 140');
    masterApicalFile = n;
  }
  const obturation = text(input.obturation, 40);
  if (obturation && !(OBTURATION_METHODS as readonly string[]).includes(obturation)) {
    fail(`obturation must be one of ${OBTURATION_METHODS.join(', ')}`);
  }
  return {
    tooth: t, canal, workingLengthMm, masterApicalFile, obturation,
    referencePoint: text(input.referencePoint, 40),
    taper: text(input.taper, 10),
    notes: text(input.notes, 500),
  };
}

/** Canals listed twice for the same tooth are refused. */
export function assertUniqueCanals(canals: readonly CanalInput[]): void {
  const keys = canals.map((c) => `${c.tooth}:${c.canal}`);
  if (new Set(keys).size !== keys.length) fail('A canal is listed twice for the same tooth');
}
