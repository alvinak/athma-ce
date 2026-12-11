/**
 * Dental medical alerts: conditions and medications that change how dental
 * care is given. The code list is fixed so reports and Rx warnings can rely on
 * it; free-text detail goes in the alert's note.
 */

export type AlertSeverity = 'info' | 'caution' | 'critical';

export interface AlertDefinition {
  code: string;
  label: string;
  category: 'medication' | 'condition' | 'allergy' | 'other';
  defaultSeverity: AlertSeverity;
}

export const ALERT_DEFINITIONS: readonly AlertDefinition[] = [
  { code: 'anticoagulant', label: 'Anticoagulant / antiplatelet therapy', category: 'medication', defaultSeverity: 'critical' },
  { code: 'bisphosphonate', label: 'Bisphosphonate / antiresorptive therapy (MRONJ risk)', category: 'medication', defaultSeverity: 'critical' },
  { code: 'immunosuppressant', label: 'Immunosuppressant or long-term steroid therapy', category: 'medication', defaultSeverity: 'caution' },
  { code: 'endocarditis_risk', label: 'Infective endocarditis risk (antibiotic prophylaxis)', category: 'condition', defaultSeverity: 'critical' },
  { code: 'prosthetic_joint', label: 'Prosthetic joint replacement', category: 'condition', defaultSeverity: 'caution' },
  { code: 'bleeding_disorder', label: 'Bleeding disorder', category: 'condition', defaultSeverity: 'critical' },
  { code: 'diabetes', label: 'Diabetes mellitus', category: 'condition', defaultSeverity: 'caution' },
  { code: 'hypertension', label: 'Hypertension', category: 'condition', defaultSeverity: 'caution' },
  { code: 'cardiac_disease', label: 'Cardiac disease / recent MI', category: 'condition', defaultSeverity: 'critical' },
  { code: 'pacemaker', label: 'Pacemaker / implanted cardiac device', category: 'condition', defaultSeverity: 'caution' },
  { code: 'epilepsy', label: 'Epilepsy / seizure disorder', category: 'condition', defaultSeverity: 'caution' },
  { code: 'asthma', label: 'Asthma', category: 'condition', defaultSeverity: 'caution' },
  { code: 'pregnancy', label: 'Pregnancy', category: 'condition', defaultSeverity: 'caution' },
  { code: 'head_neck_radiation', label: 'Head and neck radiotherapy (ORN risk)', category: 'condition', defaultSeverity: 'critical' },
  { code: 'hepatitis', label: 'Hepatitis / liver disease', category: 'condition', defaultSeverity: 'caution' },
  { code: 'kidney_disease', label: 'Chronic kidney disease', category: 'condition', defaultSeverity: 'caution' },
  { code: 'penicillin_allergy', label: 'Penicillin allergy', category: 'allergy', defaultSeverity: 'critical' },
  { code: 'nsaid_allergy', label: 'NSAID / aspirin allergy', category: 'allergy', defaultSeverity: 'critical' },
  { code: 'local_anaesthetic_allergy', label: 'Local anaesthetic allergy', category: 'allergy', defaultSeverity: 'critical' },
  { code: 'latex_allergy', label: 'Latex allergy', category: 'allergy', defaultSeverity: 'critical' },
  { code: 'other', label: 'Other (see note)', category: 'other', defaultSeverity: 'info' },
];

const BY_CODE = new Map(ALERT_DEFINITIONS.map((d) => [d.code, d]));
const SEVERITIES: readonly AlertSeverity[] = ['info', 'caution', 'critical'];

export class AlertRuleError extends Error {}

export function alertDefinition(code: string): AlertDefinition {
  const def = BY_CODE.get(code);
  if (!def) throw new AlertRuleError(`Unknown medical alert code: ${code}`);
  return def;
}

export function isSeverity(v: unknown): v is AlertSeverity {
  return typeof v === 'string' && (SEVERITIES as readonly string[]).includes(v);
}

/** Validates an alert input, filling the default severity. `other` needs a note. */
export function resolveAlertInput(input: { code: string; severity?: string | null; note?: string | null }): {
  code: string;
  severity: AlertSeverity;
  note: string | null;
} {
  const def = alertDefinition(String(input.code ?? '').trim());
  if (input.severity != null && !isSeverity(input.severity)) {
    throw new AlertRuleError(`Severity must be one of ${SEVERITIES.join(', ')}`);
  }
  const note = input.note?.trim() ? input.note.trim().slice(0, 1000) : null;
  if (def.code === 'other' && !note) throw new AlertRuleError("An 'other' alert needs a note");
  return { code: def.code, severity: (input.severity as AlertSeverity) ?? def.defaultSeverity, note };
}

/** Sort for display: critical first, then caution, then info; then by label. */
export function compareAlerts(a: { code: string; severity: AlertSeverity }, b: { code: string; severity: AlertSeverity }): number {
  const s = SEVERITIES.indexOf(b.severity) - SEVERITIES.indexOf(a.severity);
  if (s !== 0) return s;
  return (BY_CODE.get(a.code)?.label ?? a.code).localeCompare(BY_CODE.get(b.code)?.label ?? b.code);
}
