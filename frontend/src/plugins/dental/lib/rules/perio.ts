/**
 * Periodontal charting rules. Six sites per tooth:
 *   buccal side  DB, B, MB    lingual/palatal side  DL, L, ML
 * (on upper teeth the "L" sites are palatal; the UI labels them P).
 *
 * Measurements, in whole millimetres:
 *   PD  probing depth, 0–15
 *   GM  gingival margin relative to the CEJ: positive = recession,
 *       negative = margin above the CEJ (enlargement), −10 to 15
 *   CAL clinical attachment level = PD + GM (calculated, never entered)
 *
 * Pure functions, no Nest imports; copied unchanged to the frontend.
 */
import { assertFdi, isMaxillary, position, isPrimary } from './tooth-numbering';

export const PERIO_SITES = ['DB', 'B', 'MB', 'DL', 'L', 'ML'] as const;
export type PerioSite = (typeof PERIO_SITES)[number];
export const BUCCAL_SITES: readonly PerioSite[] = ['DB', 'B', 'MB'];
export const LINGUAL_SITES: readonly PerioSite[] = ['DL', 'L', 'ML'];

export class PerioRuleError extends Error {}

export interface SiteInput {
  tooth: number;
  site: PerioSite;
  probingDepth: number | null;
  gingivalMargin: number | null;
  bleeding: boolean;
  suppuration: boolean;
  plaque: boolean;
}

export interface SiteRecord extends SiteInput {
  cal: number | null;
}

export interface ToothRecordInput {
  tooth: number;
  missing: boolean;
  mobility: number | null;
  /** Furcation grade (1–3) per entrance; see furcationEntrances(). */
  furcation: Record<string, number>;
}

function intIn(v: unknown, min: number, max: number, name: string): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new PerioRuleError(`${name} must be a whole number from ${min} to ${max}`);
  return n;
}

export function cal(pd: number | null, gm: number | null): number | null {
  return pd === null || gm === null ? null : pd + gm;
}

function permanentTooth(v: unknown): number {
  let tooth: number;
  try {
    tooth = assertFdi(v);
  } catch (e) {
    throw new PerioRuleError((e as Error).message);
  }
  if (isPrimary(tooth)) throw new PerioRuleError(`Perio charting uses permanent teeth; ${tooth} is a primary tooth`);
  return tooth;
}

export function validateSite(input: Record<string, unknown>): SiteRecord {
  const tooth = permanentTooth(input.tooth);
  const site = String(input.site ?? '') as PerioSite;
  if (!PERIO_SITES.includes(site)) throw new PerioRuleError(`site must be one of ${PERIO_SITES.join(', ')}`);
  const probingDepth = intIn(input.probingDepth, 0, 15, 'probingDepth');
  const gingivalMargin = intIn(input.gingivalMargin, -10, 15, 'gingivalMargin');
  return {
    tooth, site, probingDepth, gingivalMargin,
    bleeding: Boolean(input.bleeding), suppuration: Boolean(input.suppuration), plaque: Boolean(input.plaque),
    cal: cal(probingDepth, gingivalMargin),
  };
}

/** Furcation entrances that exist on a tooth: upper molars B/MP/DP, lower molars B/L, upper first premolars MP/DP. */
export function furcationEntrances(tooth: number): string[] {
  const p = position(assertFdi(tooth));
  if (p >= 6) return isMaxillary(tooth) ? ['B', 'MP', 'DP'] : ['B', 'L'];
  if (p === 4 && isMaxillary(tooth)) return ['MP', 'DP'];
  return [];
}

export function validateToothRecord(input: Record<string, unknown>): ToothRecordInput {
  const tooth = permanentTooth(input.tooth);
  const mobility = intIn(input.mobility, 0, 3, 'mobility');
  const allowed = furcationEntrances(tooth);
  const furcation: Record<string, number> = {};
  const raw = (input.furcation ?? {}) as Record<string, unknown>;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new PerioRuleError('furcation must be an object of entrance → grade');
  for (const [entrance, grade] of Object.entries(raw)) {
    if (grade === null || grade === undefined || grade === '' || grade === 0) continue;
    if (!allowed.includes(entrance)) {
      throw new PerioRuleError(`Tooth ${tooth} has no furcation entrance '${entrance}'${allowed.length ? ` (allowed: ${allowed.join(', ')})` : ''}`);
    }
    furcation[entrance] = intIn(grade, 1, 3, `furcation ${entrance}`)!;
  }
  return { tooth, missing: Boolean(input.missing), mobility, furcation };
}

/**
 * The usual probing order: upper buccal 18→28, upper palatal 28→18,
 * lower lingual 38→48, lower buccal 48→38, sites in the direction of travel.
 * Teeth not in `teeth` (missing) are skipped.
 */
export function probingSequence(teeth: Iterable<number>): Array<{ tooth: number; site: PerioSite }> {
  const present = new Set(teeth);
  const out: Array<{ tooth: number; site: PerioSite }> = [];
  const run = (quadrant: number, outward: boolean, sitesFromDistal: readonly PerioSite[]) => {
    const positions = outward ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];
    // Moving towards the midline the distal site comes first; moving away, the mesial one.
    const sites = outward ? [...sitesFromDistal].reverse() : sitesFromDistal;
    for (const p of positions) {
      const tooth = quadrant * 10 + p;
      if (present.has(tooth)) for (const site of sites) out.push({ tooth, site });
    }
  };
  run(1, false, BUCCAL_SITES); run(2, true, BUCCAL_SITES);
  run(2, false, LINGUAL_SITES); run(1, true, LINGUAL_SITES);
  run(3, false, LINGUAL_SITES); run(4, true, LINGUAL_SITES);
  run(4, false, BUCCAL_SITES); run(3, true, BUCCAL_SITES);
  return out;
}

export interface PerioSummary {
  teeth: number;
  sitesRecorded: number;
  meanProbingDepth: number | null;
  meanCal: number | null;
  maxProbingDepth: number | null;
  bleedingPercent: number | null;
  plaquePercent: number | null;
  sites4mmPlus: number;
  sitesAtOrAboveAlert: number;
  mobileTeeth: number;
  furcationTeeth: number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Exam summary over teeth that are not marked missing. Percentages are of sites with a probing depth. */
export function summarizePerio(
  sites: readonly SiteRecord[],
  teeth: readonly ToothRecordInput[],
  pocketAlertMm: number,
): PerioSummary {
  const missing = new Set(teeth.filter((t) => t.missing).map((t) => t.tooth));
  const recorded = sites.filter((s) => !missing.has(s.tooth) && s.probingDepth !== null);
  const withCal = recorded.filter((s) => s.cal !== null);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const pds = recorded.map((s) => s.probingDepth!);
  const toothSet = new Set(recorded.map((s) => s.tooth));
  for (const t of teeth) if (!t.missing) toothSet.add(t.tooth);
  return {
    teeth: toothSet.size,
    sitesRecorded: recorded.length,
    meanProbingDepth: recorded.length ? round1(sum(pds) / recorded.length) : null,
    meanCal: withCal.length ? round1(sum(withCal.map((s) => s.cal!)) / withCal.length) : null,
    maxProbingDepth: recorded.length ? Math.max(...pds) : null,
    bleedingPercent: recorded.length ? round1((recorded.filter((s) => s.bleeding).length / recorded.length) * 100) : null,
    plaquePercent: recorded.length ? round1((recorded.filter((s) => s.plaque).length / recorded.length) * 100) : null,
    sites4mmPlus: pds.filter((d) => d >= 4).length,
    sitesAtOrAboveAlert: pds.filter((d) => d >= pocketAlertMm).length,
    mobileTeeth: teeth.filter((t) => !t.missing && (t.mobility ?? 0) > 0).length,
    furcationTeeth: teeth.filter((t) => !t.missing && Object.keys(t.furcation).length > 0).length,
  };
}

export interface SiteChange {
  tooth: number;
  site: PerioSite;
  probingDepth: [number | null, number | null];
  cal: [number | null, number | null];
  /** Change in CAL (or PD when CAL is missing); positive = worse. */
  delta: number;
}

/**
 * Sites that changed by at least `thresholdMm` between two exams (2 mm is the
 * usual clinically meaningful change). Positive delta means attachment loss.
 */
export function comparePerio(before: readonly SiteRecord[], after: readonly SiteRecord[], thresholdMm = 2): {
  worse: SiteChange[];
  better: SiteChange[];
} {
  const key = (s: { tooth: number; site: string }) => `${s.tooth}:${s.site}`;
  const prev = new Map(before.map((s) => [key(s), s]));
  const worse: SiteChange[] = [];
  const better: SiteChange[] = [];
  for (const b of after) {
    const a = prev.get(key(b));
    if (!a) continue;
    const delta = a.cal !== null && b.cal !== null
      ? b.cal - a.cal
      : a.probingDepth !== null && b.probingDepth !== null ? b.probingDepth - a.probingDepth : null;
    if (delta === null) continue;
    const change: SiteChange = { tooth: b.tooth, site: b.site, probingDepth: [a.probingDepth, b.probingDepth], cal: [a.cal, b.cal], delta };
    if (delta >= thresholdMm) worse.push(change);
    else if (delta <= -thresholdMm) better.push(change);
  }
  const order = (x: SiteChange, y: SiteChange) => x.tooth - y.tooth || PERIO_SITES.indexOf(x.site) - PERIO_SITES.indexOf(y.site);
  return { worse: worse.sort(order), better: better.sort(order) };
}

