import type { PerioSite } from '../../lib/rules/perio';

/** Teeth per arch as drawn (dentist facing the patient). */
export const UPPER_TEETH = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
export const LOWER_TEETH = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];

/** Sites of one side of a tooth, left to right on screen (mesial towards the midline). */
export function sitesOnScreen(tooth: number, side: 'buccal' | 'lingual'): PerioSite[] {
  const q = Math.floor(tooth / 10);
  const viewerLeft = q === 1 || q === 4;
  const distalFirst: PerioSite[] = side === 'buccal' ? ['DB', 'B', 'MB'] : ['DL', 'L', 'ML'];
  return viewerLeft ? distalFirst : [...distalFirst].reverse();
}

export const siteKey = (tooth: number, site: string) => `${tooth}:${site}`;

/** Upper "L" sites are palatal; label them so. */
export function siteLabel(tooth: number, site: PerioSite): string {
  const upper = Math.floor(tooth / 10) <= 2;
  return upper ? site.replace('L', 'P') : site;
}

/** Background tone for a probing depth: alert threshold and up red, 4 mm amber. */
export function depthTone(pd: number | null | undefined, alertMm: number): string {
  if (pd === null || pd === undefined) return '';
  if (pd >= alertMm) return 'bg-red-100 text-red-900 dark:bg-red-950/60 dark:text-red-100 font-semibold';
  if (pd >= 4) return 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-100';
  return '';
}
