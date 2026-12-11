/**
 * Validation for dental procedure catalogue entries. Local codes are
 * `D-` followed by 4 digits; CDT codes are licensed by the ADA, so
 * `externalCode` is left for a site that holds a licence.
 */

export const PROCEDURE_CATEGORIES = [
  'diagnostic', 'preventive', 'restorative', 'endodontic', 'periodontic', 'prosthodontic',
  'oral_surgery', 'orthodontic', 'implant', 'pediatric', 'other',
] as const;
export type ProcedureCategory = (typeof PROCEDURE_CATEGORIES)[number];

/** What a procedure is charted against. */
export const TOOTH_SCOPES = ['tooth', 'surface', 'quadrant', 'arch', 'mouth', 'multi_tooth'] as const;
export type ToothScope = (typeof TOOTH_SCOPES)[number];

export const LOCAL_CODE_PATTERN = /^D-\d{4}$/;

export class CatalogRuleError extends Error {}

export interface CatalogDurations {
  prepMinutes: number;
  baseMinutes: number;
  perToothMinutes: number;
  cleanupMinutes: number;
}

function minutes(v: unknown, name: string, max = 480): number {
  const n = v === undefined || v === null || v === '' ? 0 : Number(v);
  if (!Number.isInteger(n) || n < 0 || n > max) throw new CatalogRuleError(`${name} must be a whole number of minutes from 0 to ${max}`);
  return n;
}

export function validateCatalogEntry(input: Record<string, unknown>): {
  code: string;
  name: string;
  category: ProcedureCategory;
  toothScope: ToothScope;
  requiresSurfaces: boolean;
  durations: CatalogDurations;
} {
  const code = String(input.code ?? '').trim().toUpperCase();
  if (!LOCAL_CODE_PATTERN.test(code)) throw new CatalogRuleError('code must look like D-1234');
  const name = String(input.name ?? '').trim();
  if (!name || name.length > 200) throw new CatalogRuleError('name is required (max 200 characters)');
  const category = String(input.category ?? '') as ProcedureCategory;
  if (!PROCEDURE_CATEGORIES.includes(category)) throw new CatalogRuleError(`category must be one of ${PROCEDURE_CATEGORIES.join(', ')}`);
  const toothScope = String(input.toothScope ?? 'tooth') as ToothScope;
  if (!TOOTH_SCOPES.includes(toothScope)) throw new CatalogRuleError(`toothScope must be one of ${TOOTH_SCOPES.join(', ')}`);
  const requiresSurfaces = toothScope === 'surface' ? true : Boolean(input.requiresSurfaces);
  if (requiresSurfaces && toothScope !== 'surface' && toothScope !== 'tooth') {
    throw new CatalogRuleError('requiresSurfaces only applies to tooth or surface procedures');
  }
  const durations: CatalogDurations = {
    prepMinutes: minutes(input.prepMinutes, 'prepMinutes', 120),
    baseMinutes: minutes(input.baseMinutes, 'baseMinutes'),
    perToothMinutes: minutes(input.perToothMinutes, 'perToothMinutes', 120),
    cleanupMinutes: minutes(input.cleanupMinutes, 'cleanupMinutes', 120),
  };
  if (durations.baseMinutes === 0 && durations.perToothMinutes === 0) {
    throw new CatalogRuleError('baseMinutes or perToothMinutes must be more than 0');
  }
  return { code, name, category, toothScope, requiresSurfaces, durations };
}
