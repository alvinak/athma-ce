/**
 * Dentition layouts and primary → permanent succession. Pure functions.
 */
import { assertFdi, isPrimary, position, quadrantDigit, PERMANENT_TEETH, PRIMARY_TEETH } from './tooth-numbering';

export type DentitionKind = 'permanent' | 'primary' | 'mixed';

/** The permanent tooth that replaces a primary tooth (51 → 11, 85 → 45). */
export function successorOf(primaryFdi: number): number {
  const fdi = assertFdi(primaryFdi);
  if (!isPrimary(fdi)) throw new Error(`${fdi} is not a primary tooth`);
  return (quadrantDigit(fdi) - 4) * 10 + position(fdi);
}

/** The primary tooth a permanent tooth replaces, or null for molars 6-8. */
export function predecessorOf(permanentFdi: number): number | null {
  const fdi = assertFdi(permanentFdi);
  if (isPrimary(fdi)) throw new Error(`${fdi} is not a permanent tooth`);
  return position(fdi) <= 5 ? (quadrantDigit(fdi) + 4) * 10 + position(fdi) : null;
}

/** Suggested default chart for a patient's age in whole years. */
export function defaultDentitionForAge(ageYears: number | null | undefined): DentitionKind {
  if (ageYears === null || ageYears === undefined || !Number.isFinite(ageYears)) return 'permanent';
  if (ageYears < 6) return 'primary';
  if (ageYears < 13) return 'mixed';
  return 'permanent';
}

/**
 * Chart layout as four quadrants (UR, UL, LL, LR), each listed from the
 * midline outwards. For a mixed dentition, positions 1-5 show the primary
 * tooth unless its successor is marked erupted; molars 6-8 are always
 * permanent.
 */
export function buildDentition(kind: DentitionKind, eruptedPermanent: Iterable<number> = []): number[][] {
  const erupted = new Set(eruptedPermanent);
  return [1, 2, 3, 4].map((q) => {
    if (kind === 'permanent') return [1, 2, 3, 4, 5, 6, 7, 8].map((n) => q * 10 + n);
    if (kind === 'primary') return [1, 2, 3, 4, 5].map((n) => (q + 4) * 10 + n);
    return [1, 2, 3, 4, 5, 6, 7, 8].map((n) => {
      const permanent = q * 10 + n;
      if (n >= 6 || erupted.has(permanent)) return permanent;
      return (q + 4) * 10 + n;
    });
  });
}

export const TOOTH_STATUSES = ['erupted', 'unerupted', 'exfoliated', 'congenitally_missing'] as const;
export type ToothStatus = (typeof TOOTH_STATUSES)[number];

/**
 * Which chart to show, from age plus any per-tooth eruption records:
 *  - a child (primary by age) with a permanent tooth marked erupted → mixed;
 *  - a mixed dentition where every primary tooth has gone (exfoliated, or its
 *    successor erupted) → permanent;
 *  - an adult with a primary tooth marked erupted (retained) → mixed, showing
 *    that primary tooth in place of its successor.
 * Returns the layout kind and the permanent teeth to show in mixed positions.
 */
export function resolveDentition(
  ageYears: number | null | undefined,
  statuses: ReadonlyArray<{ tooth: number; status: ToothStatus }>,
): { kind: DentitionKind; eruptedPermanent: number[] } {
  const byTooth = new Map(statuses.map((s) => [s.tooth, s.status]));
  const eruptedPermanent = PERMANENT_TEETH.filter((t) => byTooth.get(t) === 'erupted');
  let kind = defaultDentitionForAge(ageYears);

  if (kind === 'permanent') {
    const retained = PRIMARY_TEETH.filter((t) => byTooth.get(t) === 'erupted');
    if (!retained.length) return { kind, eruptedPermanent: [] };
    const hidden = new Set(retained.map(successorOf));
    return { kind: 'mixed', eruptedPermanent: PERMANENT_TEETH.filter((t) => !hidden.has(t)) };
  }
  if (kind === 'primary' && eruptedPermanent.length) kind = 'mixed';
  if (kind === 'mixed') {
    const allGone = PRIMARY_TEETH.every((p) => byTooth.get(p) === 'exfoliated' || byTooth.get(successorOf(p)) === 'erupted');
    if (allGone) return { kind: 'permanent', eruptedPermanent: [] };
  }
  return { kind, eruptedPermanent };
}

export function isToothStatus(v: unknown): v is ToothStatus {
  return typeof v === 'string' && (TOOTH_STATUSES as readonly string[]).includes(v);
}
