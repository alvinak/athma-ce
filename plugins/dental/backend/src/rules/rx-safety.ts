/**
 * Dental prescription safety checks. They compare the drugs being prescribed
 * with the patient's dental medical alerts, the allergies and current
 * medications recorded on the encounter, and the medication master's
 * interaction and contraindication lists. The result is advisory: warnings the
 * prescriber must acknowledge, never a block or an automatic choice. There is
 * no structured patient allergy list in core, so free-text matching can miss
 * things; the UI says so. Pure: no I/O.
 */

export class RxRuleError extends Error {}

export const RX_LANGUAGES = ['en', 'ar', 'hi', 'ml'] as const;
export type RxLanguage = (typeof RX_LANGUAGES)[number];

export interface RxDrug {
  drugName: string;
  genericName?: string | null;
  drugClass?: string | null;
  interactions?: string[] | null;
  contraindications?: string[] | null;
}

export interface RxContext {
  /** Dental medical alert codes (penicillin_allergy, anticoagulant, …). */
  alerts: string[];
  /** Free-text allergies from the encounter and triage. */
  allergies: string[];
  /** Free-text current medications from the encounter and active core prescriptions. */
  currentMedications: string[];
}

export type RxSeverity = 'high' | 'moderate';

export interface RxWarning {
  /** Stable id: the prescriber acknowledges warnings by key. */
  key: string;
  severity: RxSeverity;
  drug: string;
  message: string;
}

const FAMILIES: Record<string, string[]> = {
  penicillin: ['penicillin', 'amoxicillin', 'amoxycillin', 'ampicillin', 'co-amoxiclav', 'cloxacillin', 'flucloxacillin', 'dicloxacillin', 'piperacillin'],
  nsaid: ['ibuprofen', 'diclofenac', 'naproxen', 'aspirin', 'acetylsalicylic', 'ketorolac', 'aceclofenac', 'mefenamic', 'etoricoxib', 'celecoxib', 'indomethacin', 'piroxicam', 'nimesulide'],
  local_anaesthetic: ['lidocaine', 'lignocaine', 'articaine', 'mepivacaine', 'bupivacaine', 'prilocaine'],
  inr_raising: ['metronidazole', 'azithromycin', 'clarithromycin', 'erythromycin', 'fluconazole', 'miconazole', 'ciprofloxacin'],
  tetracycline: ['tetracycline', 'doxycycline', 'minocycline'],
  sulfonamide: ['sulfamethoxazole', 'sulfadiazine', 'sulfasalazine', 'co-trimoxazole'],
};

const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const slug = (s: string) => norm(s).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

function names(d: RxDrug): string {
  return `${norm(d.drugName)} ${norm(d.genericName)}`;
}

/** Families a drug belongs to, from its name, generic name or class. */
export function drugFamilies(d: RxDrug): string[] {
  const n = names(d);
  const cls = norm(d.drugClass);
  const out = Object.entries(FAMILIES).filter(([, words]) => words.some((w) => n.includes(w))).map(([f]) => f);
  if (cls.includes('penicillin') && !out.includes('penicillin')) out.push('penicillin');
  if ((cls.includes('nsaid') || cls.includes('anti-inflammatory')) && !out.includes('nsaid')) out.push('nsaid');
  return out;
}

const label = (d: RxDrug) => d.genericName && norm(d.genericName) !== norm(d.drugName) ? `${d.drugName} (${d.genericName})` : d.drugName;

/** All warnings for a set of drugs, de-duplicated by key, high severity first. */
export function rxWarnings(drugs: RxDrug[], ctx: RxContext): RxWarning[] {
  const out = new Map<string, RxWarning>();
  const add = (w: RxWarning) => { if (!out.has(w.key)) out.set(w.key, w); };
  const alerts = new Set(ctx.alerts);

  drugs.forEach((d) => {
    const fam = new Set(drugFamilies(d));
    const id = slug(d.genericName || d.drugName);
    const who = label(d);
    const contra = (d.contraindications ?? []).map(norm);

    const alertRule = (alert: string, family: string, severity: RxSeverity, message: string) => {
      if (alerts.has(alert) && fam.has(family)) add({ key: `${alert}:${id}`, severity, drug: who, message });
    };
    alertRule('penicillin_allergy', 'penicillin', 'high', 'Patient has a penicillin allergy alert.');
    alertRule('nsaid_allergy', 'nsaid', 'high', 'Patient has an NSAID / aspirin allergy alert.');
    alertRule('local_anaesthetic_allergy', 'local_anaesthetic', 'high', 'Patient has a local anaesthetic allergy alert.');
    alertRule('anticoagulant', 'nsaid', 'high', 'Patient is on anticoagulant / antiplatelet therapy: NSAIDs raise bleeding risk.');
    alertRule('bleeding_disorder', 'nsaid', 'high', 'Patient has a bleeding disorder: NSAIDs raise bleeding risk.');
    alertRule('anticoagulant', 'inr_raising', 'moderate', 'Patient is on anticoagulant therapy: this drug can raise INR.');
    alertRule('pregnancy', 'tetracycline', 'high', 'Patient is pregnant: tetracyclines are contraindicated.');
    alertRule('pregnancy', 'nsaid', 'moderate', 'Patient is pregnant: avoid NSAIDs, especially in the third trimester.');
    alertRule('asthma', 'nsaid', 'moderate', 'Patient has asthma: NSAIDs can trigger bronchospasm.');
    alertRule('kidney_disease', 'nsaid', 'moderate', 'Patient has chronic kidney disease: NSAIDs can worsen renal function.');

    const contraRule = (alert: string, pattern: RegExp, severity: RxSeverity, what: string) => {
      if (!alerts.has(alert)) return;
      const hit = contra.find((c) => pattern.test(c));
      if (hit) add({ key: `${alert}:contra:${id}`, severity, drug: who, message: `Contraindication listed for ${what}: "${hit}".` });
    };
    contraRule('pregnancy', /pregnan/, 'high', 'pregnancy');
    contraRule('kidney_disease', /renal|kidney/, 'moderate', 'kidney disease');
    contraRule('hepatitis', /hepatic|liver/, 'moderate', 'liver disease');

    // Free-text allergies: by drug name or by family ("Penicillin" → amoxicillin).
    ctx.allergies.map(norm).filter((a) => a.length >= 3).forEach((a) => {
      const n = names(d);
      const byName = n.includes(a) || (norm(d.genericName).length >= 4 && a.includes(norm(d.genericName)));
      const byFamily =
        (a.includes('penicillin') && fam.has('penicillin'))
        || ((a.includes('nsaid') || a.includes('aspirin')) && fam.has('nsaid'))
        || (a.includes('sulfa') && fam.has('sulfonamide'))
        || ((a.includes('anaesthe') || a.includes('anesthe') || a.includes('caine')) && fam.has('local_anaesthetic'));
      if (byName || byFamily) {
        add({ key: `allergy:${slug(a)}:${id}`, severity: 'high', drug: who, message: `Recorded allergy: "${a}".` });
      }
    });

    // Current medications against the drug's listed interactions.
    const interactions = (d.interactions ?? []).map(norm).filter((i) => i.length >= 3);
    ctx.currentMedications.forEach((m) => {
      const med = norm(m);
      const medWord = med.split(/[\s(,]/)[0] ?? '';
      const hit = interactions.find((i) => med.includes(i) || (medWord.length >= 4 && i.includes(medWord))
        || (i.startsWith('nsaid') && (FAMILIES.nsaid ?? []).some((w) => med.includes(w))));
      if (hit) {
        add({ key: `interaction:${slug(medWord || med)}:${id}`, severity: 'moderate', drug: who, message: `Interacts with current medication "${m.trim()}" (listed: ${hit}).` });
      }
    });
  });

  // Within the prescription: the same drug twice, or two NSAIDs.
  const seen = new Map<string, string>();
  const nsaids: string[] = [];
  drugs.forEach((d) => {
    const id = slug(d.genericName || d.drugName);
    if (seen.has(id)) add({ key: `duplicate:${id}`, severity: 'moderate', drug: label(d), message: 'The same drug is prescribed twice.' });
    seen.set(id, d.drugName);
    if (drugFamilies(d).includes('nsaid')) nsaids.push(label(d));
  });
  if (nsaids.length > 1) {
    add({ key: `duplicate:nsaid`, severity: 'moderate', drug: nsaids.join(', '), message: 'More than one NSAID is prescribed.' });
  }

  return [...out.values()].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'high' ? -1 : 1));
}

/** Warning keys not in the acknowledged list. */
export function unacknowledged(warnings: RxWarning[], acknowledged: string[]): RxWarning[] {
  const ack = new Set(acknowledged);
  return warnings.filter((w) => !ack.has(w.key));
}

export interface RxItemInput {
  medicationId?: string | null;
  drugName: string;
  genericName?: string | null;
  dosage: string;
  route: string;
  frequency: string;
  duration?: string | null;
  quantity?: string | null;
  instructions?: string | null;
}

const ROUTES = ['oral', 'topical', 'mouthwash', 'sublingual', 'buccal', 'intramuscular', 'intravenous', 'local_infiltration', 'other'];
export const RX_ROUTES = ROUTES;

/** Validates and trims the drug lines of a prescription (1–10 lines). */
export function validateRxItems(input: unknown): RxItemInput[] {
  if (!Array.isArray(input) || input.length === 0) throw new RxRuleError('Add at least one drug');
  if (input.length > 10) throw new RxRuleError('At most 10 drugs per prescription');
  return input.map((raw, i) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const text = (k: string, max: number, required: boolean) => {
      const v = typeof r[k] === 'string' ? (r[k] as string).trim() : r[k] === undefined || r[k] === null ? '' : String(r[k]).trim();
      if (required && !v) throw new RxRuleError(`Drug ${i + 1}: ${k} is required`);
      if (v.length > max) throw new RxRuleError(`Drug ${i + 1}: ${k} is at most ${max} characters`);
      return v || null;
    };
    const route = text('route', 30, true)!.toLowerCase();
    if (!ROUTES.includes(route)) throw new RxRuleError(`Drug ${i + 1}: route must be one of ${ROUTES.join(', ')}`);
    return {
      medicationId: text('medicationId', 36, false),
      drugName: text('drugName', 200, true)!,
      genericName: text('genericName', 200, false),
      dosage: text('dosage', 100, true)!,
      route,
      frequency: text('frequency', 100, true)!,
      duration: text('duration', 60, false),
      quantity: text('quantity', 60, false),
      instructions: text('instructions', 500, false),
    };
  });
}

export interface InstructionTranslation { title: string; body: string }

/** An instruction in the language asked for, English when that is missing. */
export function renderInstruction(
  translations: Partial<Record<string, InstructionTranslation>>,
  language: string,
): InstructionTranslation & { language: string } {
  const t = translations[language];
  if (t?.title && t?.body) return { ...t, language };
  const en = translations.en;
  if (!en) throw new RxRuleError('Instruction has no English text');
  return { ...en, language: 'en' };
}
