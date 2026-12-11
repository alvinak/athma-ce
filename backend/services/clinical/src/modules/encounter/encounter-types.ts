/**
 * Encounter types accepted on POST /encounters.
 *
 * Core ships a small built-in set. Specialty plugins add their own through
 * ExtensionRegistry.registerEncounterType() in onPluginInit (for example
 * oncology registers `oncology_consult`). An encounter type is optional on
 * create; when omitted the column keeps its database default ('outpatient').
 */

export const BUILT_IN_ENCOUNTER_TYPES = [
  'outpatient',
  'inpatient',
  'inpatient_admission',
  'emergency',
  'daycare',
  'telehealth',
] as const;

/** Codes are lower snake_case, 2–50 characters, starting with a letter. */
export const ENCOUNTER_TYPE_CODE_PATTERN = /^[a-z][a-z0-9_]{1,49}$/;

export function allowedEncounterTypes(pluginTypeCodes: readonly string[]): Set<string> {
  return new Set<string>([...BUILT_IN_ENCOUNTER_TYPES, ...pluginTypeCodes]);
}

export function isAllowedEncounterType(code: string, pluginTypeCodes: readonly string[]): boolean {
  return allowedEncounterTypes(pluginTypeCodes).has(code);
}
