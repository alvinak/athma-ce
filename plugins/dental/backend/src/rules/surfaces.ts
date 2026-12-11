/**
 * Tooth surfaces. Stored as a canonical string over the letters M O I D B L P:
 *   M mesial, D distal, B buccal/labial (facial), O occlusal (posterior only),
 *   I incisal (anterior only), L lingual (lower teeth), P palatal (upper teeth).
 * Normalising: upper-cases, drops spaces, removes duplicates, sorts into
 * M O I D B L P order, maps F (facial) to B, and maps L on an upper tooth to P
 * (common shorthand). Anything still invalid for the tooth throws.
 */
import { isAnterior, isMaxillary, assertFdi } from './tooth-numbering';

export const SURFACE_ORDER = ['M', 'O', 'I', 'D', 'B', 'L', 'P'] as const;
export type Surface = (typeof SURFACE_ORDER)[number];

export class SurfaceError extends Error {}

/** Surfaces that exist on this tooth. */
export function validSurfaces(fdi: number): Surface[] {
  assertFdi(fdi);
  const occlusal: Surface = isAnterior(fdi) ? 'I' : 'O';
  const inner: Surface = isMaxillary(fdi) ? 'P' : 'L';
  return SURFACE_ORDER.filter((s) => s === 'M' || s === 'D' || s === 'B' || s === occlusal || s === inner);
}

export function normalizeSurfaces(fdi: number, raw: string | readonly string[] | null | undefined): string {
  const input = Array.isArray(raw) ? raw.join('') : String(raw ?? '');
  const letters = input.toUpperCase().replace(/[\s,]/g, '').split('').filter(Boolean);
  const allowed = new Set(validSurfaces(fdi));
  const out = new Set<Surface>();
  for (let ch of letters) {
    if (ch === 'F') ch = 'B';
    if (ch === 'L' && isMaxillary(fdi)) ch = 'P';
    if (!allowed.has(ch as Surface)) {
      throw new SurfaceError(`Surface '${ch}' is not valid for tooth ${fdi} (allowed: ${[...allowed].join('')})`);
    }
    out.add(ch as Surface);
  }
  return SURFACE_ORDER.filter((s) => out.has(s)).join('');
}
