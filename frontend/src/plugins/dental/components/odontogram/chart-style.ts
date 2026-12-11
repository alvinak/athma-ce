/**
 * Colours and drawing rules for chart codes. One place, so the odontogram,
 * its legend and the printed chart always agree.
 */
import type { Surface } from '../../lib/rules/surfaces';
import { isMaxillary, quadrantOf } from '../../lib/rules/tooth-numbering';
import type { ToothState } from '../../lib/rules/tooth-state';

export const CODE_COLOR: Record<string, string> = {
  caries: '#dc2626',
  fracture: '#ea580c',
  attrition: '#ca8a04',
  watch: '#9333ea',
  periapical_lesion: '#dc2626',
  root_remnant: '#78716c',
  impacted: '#64748b',
  unerupted: '#64748b',
  restoration_amalgam: '#475569',
  restoration_composite: '#2563eb',
  inlay: '#d97706',
  onlay: '#d97706',
  sealant: '#16a34a',
  veneer: '#0d9488',
  crown: '#d97706',
  bridge_abutment: '#7c3aed',
  bridge_pontic: '#7c3aed',
  implant_crown: '#0891b2',
  root_canal: '#dc2626',
  post_core: '#1e293b',
  pulpotomy: '#dc2626',
  missing: '#94a3b8',
  extracted: '#94a3b8',
  implant: '#0891b2',
  denture: '#db2777',
};

/** Surface fill priority: restorations first so recurrent caries shows as a hatch on top. */
const SURFACE_FILL_ORDER = [
  'restoration_amalgam', 'restoration_composite', 'inlay', 'onlay', 'sealant', 'caries', 'fracture', 'attrition', 'watch',
];

export function surfaceFill(codes: readonly string[] | undefined): { fill: string | null; cariesOverlay: boolean } {
  if (!codes?.length) return { fill: null, cariesOverlay: false };
  const top = SURFACE_FILL_ORDER.find((c) => codes.includes(c)) ?? codes[0]!;
  return { fill: CODE_COLOR[top] ?? '#64748b', cariesOverlay: top !== 'caries' && codes.includes('caries') };
}

/** Whole-tooth crown treatment, if any (crown, abutment, implant crown, pontic, denture). */
export function crownCover(st: ToothState | undefined): string | null {
  if (!st) return null;
  for (const c of ['implant_crown', 'bridge_pontic', 'bridge_abutment', 'crown', 'denture']) if (st.codes.includes(c)) return c;
  return null;
}

/**
 * Which edge of the drawn crown box shows each surface. Buccal faces the
 * outside of the chart (top for upper teeth, bottom for lower); mesial faces
 * the midline, so it flips between the left and right halves of the chart.
 */
export function surfaceEdges(tooth: number): { top: Surface; bottom: Surface; left: Surface; right: Surface; centre: Surface } {
  const upper = isMaxillary(tooth);
  const q = quadrantOf(tooth);
  const viewerLeft = q === 'UR' || q === 'LR';
  const p = tooth % 10;
  const centre: Surface = p <= 3 ? 'I' : 'O';
  return {
    top: upper ? 'B' : 'L',
    bottom: upper ? 'P' : 'B',
    left: viewerLeft ? 'D' : 'M',
    right: viewerLeft ? 'M' : 'D',
    centre,
  };
}

export interface LegendItem {
  code: string;
  label: string;
  swatch: 'fill' | 'border' | 'line' | 'cross' | 'circle';
}

export const LEGEND: LegendItem[] = [
  { code: 'caries', label: 'Caries', swatch: 'fill' },
  { code: 'restoration_amalgam', label: 'Amalgam', swatch: 'fill' },
  { code: 'restoration_composite', label: 'Composite', swatch: 'fill' },
  { code: 'inlay', label: 'Inlay / onlay', swatch: 'fill' },
  { code: 'sealant', label: 'Sealant', swatch: 'fill' },
  { code: 'crown', label: 'Crown', swatch: 'border' },
  { code: 'bridge_abutment', label: 'Bridge', swatch: 'border' },
  { code: 'implant', label: 'Implant', swatch: 'border' },
  { code: 'veneer', label: 'Veneer', swatch: 'fill' },
  { code: 'root_canal', label: 'Root canal', swatch: 'line' },
  { code: 'periapical_lesion', label: 'Periapical lesion', swatch: 'circle' },
  { code: 'missing', label: 'Missing / extracted', swatch: 'cross' },
  { code: 'denture', label: 'Denture', swatch: 'border' },
  { code: 'watch', label: 'Watch', swatch: 'fill' },
];
