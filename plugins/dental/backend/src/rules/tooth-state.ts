/**
 * Chart findings and how they fold into the state of each tooth.
 *
 * A chart entry records one finding on one tooth (a condition such as caries,
 * a restoration such as a crown, or an absence such as an extraction). Entries
 * are never edited in place: a finding that no longer applies is resolved
 * (with a time), and a mistake is marked entered-in-error. Folding the entries
 * that were present at a moment gives the chart at that moment, so history,
 * "chart as of" and comparisons all come from the same data.
 *
 * Pure functions, no Nest imports; copied unchanged to the frontend.
 */
import { assertFdi } from './tooth-numbering';
import { normalizeSurfaces, SURFACE_ORDER, type Surface } from './surfaces';

export type ChartCodeKind = 'condition' | 'restoration' | 'absence' | 'replacement';
export type SurfaceRule = 'required' | 'optional' | 'none';

export interface ChartCodeDefinition {
  code: string;
  label: string;
  kind: ChartCodeKind;
  surfaces: SurfaceRule;
  /** Drawn on the root rather than the crown. */
  root?: boolean;
}

export const CHART_CODES: readonly ChartCodeDefinition[] = [
  { code: 'caries', label: 'Caries', kind: 'condition', surfaces: 'required' },
  { code: 'fracture', label: 'Fracture', kind: 'condition', surfaces: 'optional' },
  { code: 'attrition', label: 'Wear / attrition', kind: 'condition', surfaces: 'optional' },
  { code: 'watch', label: 'Watch', kind: 'condition', surfaces: 'optional' },
  { code: 'periapical_lesion', label: 'Periapical lesion', kind: 'condition', surfaces: 'none', root: true },
  { code: 'root_remnant', label: 'Root remnant', kind: 'condition', surfaces: 'none', root: true },
  { code: 'impacted', label: 'Impacted', kind: 'condition', surfaces: 'none' },
  { code: 'unerupted', label: 'Unerupted', kind: 'condition', surfaces: 'none' },
  { code: 'restoration_amalgam', label: 'Amalgam restoration', kind: 'restoration', surfaces: 'required' },
  { code: 'restoration_composite', label: 'Composite restoration', kind: 'restoration', surfaces: 'required' },
  { code: 'inlay', label: 'Inlay', kind: 'restoration', surfaces: 'required' },
  { code: 'onlay', label: 'Onlay', kind: 'restoration', surfaces: 'required' },
  { code: 'sealant', label: 'Sealant', kind: 'restoration', surfaces: 'optional' },
  { code: 'veneer', label: 'Veneer', kind: 'restoration', surfaces: 'none' },
  { code: 'crown', label: 'Crown', kind: 'restoration', surfaces: 'none' },
  { code: 'bridge_abutment', label: 'Bridge abutment', kind: 'restoration', surfaces: 'none' },
  { code: 'implant_crown', label: 'Implant crown', kind: 'restoration', surfaces: 'none' },
  { code: 'root_canal', label: 'Root canal treatment', kind: 'restoration', surfaces: 'none', root: true },
  { code: 'post_core', label: 'Post and core', kind: 'restoration', surfaces: 'none', root: true },
  { code: 'pulpotomy', label: 'Pulpotomy', kind: 'restoration', surfaces: 'none', root: true },
  { code: 'missing', label: 'Missing', kind: 'absence', surfaces: 'none' },
  { code: 'extracted', label: 'Extracted', kind: 'absence', surfaces: 'none' },
  { code: 'implant', label: 'Implant', kind: 'replacement', surfaces: 'none', root: true },
  { code: 'bridge_pontic', label: 'Bridge pontic', kind: 'replacement', surfaces: 'none' },
  { code: 'denture', label: 'Denture tooth', kind: 'replacement', surfaces: 'none' },
];

const BY_CODE = new Map(CHART_CODES.map((c) => [c.code, c]));

export class ChartRuleError extends Error {}

export function chartCode(code: string): ChartCodeDefinition {
  const def = BY_CODE.get(code);
  if (!def) throw new ChartRuleError(`Unknown chart code: ${code}`);
  return def;
}

/** Validates a new finding; returns the FDI tooth and canonical surfaces. */
export function validateChartEntry(input: { tooth: unknown; code: unknown; surfaces?: unknown }): {
  tooth: number;
  code: string;
  surfaces: string;
} {
  let tooth: number;
  try {
    tooth = assertFdi(input.tooth);
  } catch (e) {
    throw new ChartRuleError((e as Error).message);
  }
  const def = chartCode(String(input.code ?? ''));
  const raw = Array.isArray(input.surfaces) ? input.surfaces.map(String) : String(input.surfaces ?? '');
  let surfaces: string;
  try {
    surfaces = normalizeSurfaces(tooth, raw);
  } catch (e) {
    throw new ChartRuleError((e as Error).message);
  }
  if (def.surfaces === 'required' && !surfaces) throw new ChartRuleError(`${def.label} needs at least one surface`);
  if (def.surfaces === 'none' && surfaces) throw new ChartRuleError(`${def.label} applies to the whole tooth, not to surfaces`);
  return { tooth, code: def.code, surfaces };
}

/**
 * Bridge parts added together form one bridge: at least one abutment (or
 * implant crown) and at least one pontic, all in the same arch.
 */
export function validateBridge(entries: ReadonlyArray<{ tooth: number; code: string }>): void {
  const parts = entries.filter((e) => e.code === 'bridge_abutment' || e.code === 'bridge_pontic');
  if (!parts.length) return;
  if (!parts.some((p) => p.code === 'bridge_pontic') || !parts.some((p) => p.code === 'bridge_abutment')) {
    throw new ChartRuleError('A bridge needs at least one abutment and one pontic, added together');
  }
  const upper = (t: number) => [1, 2, 5, 6].includes(Math.floor(t / 10));
  if (new Set(parts.map((p) => upper(p.tooth))).size > 1) throw new ChartRuleError('A bridge cannot span both arches');
  if (new Set(parts.map((p) => p.tooth)).size !== parts.length) throw new ChartRuleError('A tooth can appear only once in a bridge');
}

export type EntryStatus = 'present' | 'resolved' | 'entered_in_error';

export interface ChartEntryLike {
  id: string;
  tooth: number;
  code: string;
  surfaces: string;
  status: EntryStatus;
  recordedAt: Date | string;
  resolvedAt?: Date | string | null;
}

export type ToothPresence = 'present' | 'missing' | 'implant' | 'pontic';

export interface ToothState {
  tooth: number;
  presence: ToothPresence;
  /** Whole-tooth codes (crown, root_canal, missing ...), sorted. */
  codes: string[];
  /** Surface-level codes per surface, e.g. { O: ['caries'], M: ['restoration_composite'] }. */
  surfaces: Partial<Record<Surface, string[]>>;
  entryIds: string[];
}

const time = (d: Date | string) => (d instanceof Date ? d.getTime() : new Date(d).getTime());

/** True when the entry was on the chart at `asOf` (entered-in-error never counts). */
export function isActiveAt(e: ChartEntryLike, asOf: Date | string | number = Date.now()): boolean {
  if (e.status === 'entered_in_error') return false;
  const at = typeof asOf === 'number' ? asOf : time(asOf);
  if (time(e.recordedAt) > at) return false;
  if (e.resolvedAt && time(e.resolvedAt) <= at) return false;
  return true;
}

function presenceOf(codes: Set<string>): ToothPresence {
  if (codes.has('implant')) return 'implant';
  if (codes.has('bridge_pontic')) return 'pontic';
  if (codes.has('missing') || codes.has('extracted')) return 'missing';
  return 'present';
}

/** Chart state per tooth from the entries active at `asOf`. Teeth with no entries are omitted. */
export function foldChart(entries: readonly ChartEntryLike[], asOf: Date | string | number = Date.now()): Map<number, ToothState> {
  const out = new Map<number, ToothState>();
  const whole = new Map<number, Set<string>>();
  for (const e of entries) {
    if (!isActiveAt(e, asOf)) continue;
    let st = out.get(e.tooth);
    if (!st) {
      st = { tooth: e.tooth, presence: 'present', codes: [], surfaces: {}, entryIds: [] };
      out.set(e.tooth, st);
      whole.set(e.tooth, new Set());
    }
    st.entryIds.push(e.id);
    if (e.surfaces) {
      for (const s of e.surfaces.split('') as Surface[]) {
        const list = (st.surfaces[s] ??= []);
        if (!list.includes(e.code)) list.push(e.code);
      }
    } else {
      whole.get(e.tooth)!.add(e.code);
    }
  }
  for (const [tooth, st] of out) {
    const codes = whole.get(tooth)!;
    st.codes = [...codes].sort();
    st.presence = presenceOf(codes);
    for (const s of Object.keys(st.surfaces) as Surface[]) st.surfaces[s]!.sort();
  }
  return out;
}

/** Comparable items for a tooth: whole-tooth codes, and `code:SURFACES` for surface codes. */
export function toothItems(st: ToothState | undefined): string[] {
  if (!st) return [];
  const byCode = new Map<string, Set<Surface>>();
  for (const s of SURFACE_ORDER) {
    for (const code of st.surfaces[s] ?? []) {
      if (!byCode.has(code)) byCode.set(code, new Set());
      byCode.get(code)!.add(s);
    }
  }
  const items = [...st.codes];
  for (const [code, set] of byCode) items.push(`${code}:${SURFACE_ORDER.filter((s) => set.has(s)).join('')}`);
  return items.sort();
}

export interface ToothChange {
  tooth: number;
  added: string[];
  removed: string[];
}

/** Per-tooth differences between two folded charts, ordered by tooth number. */
export function diffChart(before: Map<number, ToothState>, after: Map<number, ToothState>): ToothChange[] {
  const teeth = [...new Set([...before.keys(), ...after.keys()])].sort((a, b) => a - b);
  const changes: ToothChange[] = [];
  for (const tooth of teeth) {
    const a = new Set(toothItems(before.get(tooth)));
    const b = new Set(toothItems(after.get(tooth)));
    const added = [...b].filter((x) => !a.has(x));
    const removed = [...a].filter((x) => !b.has(x));
    if (added.length || removed.length) changes.push({ tooth, added, removed });
  }
  return changes;
}
