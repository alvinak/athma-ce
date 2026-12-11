/**
 * Dental consent rules: who signs (patient or guardian), witness requirement,
 * and the text that is hashed so the signed wording can be proven later.
 * Pure: no I/O.
 */

export class ConsentRuleError extends Error {}

export const SIGNERS = ['patient', 'guardian'] as const;
export type Signer = (typeof SIGNERS)[number];

export const GUARDIAN_RELATIONS = ['parent', 'legal_guardian', 'spouse', 'child', 'sibling', 'other'] as const;

export const CONSENT_LANGUAGES = ['en', 'ar', 'hi', 'ml'] as const;

/** Whole years between a date of birth (YYYY-MM-DD or Date) and a day. */
export function ageInYears(dateOfBirth: Date | string, on: Date = new Date()): number {
  const dob = typeof dateOfBirth === 'string' ? new Date(`${dateOfBirth.slice(0, 10)}T00:00:00Z`) : dateOfBirth;
  let age = on.getUTCFullYear() - dob.getUTCFullYear();
  const beforeBirthday = on.getUTCMonth() < dob.getUTCMonth()
    || (on.getUTCMonth() === dob.getUTCMonth() && on.getUTCDate() < dob.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
}

export interface SignerInput {
  signer: Signer;
  guardianName: string | null;
  guardianRelation: string | null;
  guardianIdNumber: string | null;
}

/**
 * The signer: a patient below the minor age must be signed for by a guardian;
 * a guardian needs a name and relation. With no date of birth on file either
 * signer is accepted.
 */
export function validateSigner(
  input: Record<string, unknown>,
  dateOfBirth: Date | string | null,
  minorAgeYears: number,
  on: Date = new Date(),
): SignerInput & { minor: boolean } {
  const minor = dateOfBirth ? ageInYears(dateOfBirth, on) < minorAgeYears : false;
  const signer = String(input.signer ?? (minor ? 'guardian' : 'patient')) as Signer;
  if (!SIGNERS.includes(signer)) throw new ConsentRuleError('signer must be patient or guardian');
  if (minor && signer !== 'guardian') {
    throw new ConsentRuleError(`The patient is under ${minorAgeYears}: a parent or guardian must sign`);
  }
  const text = (v: unknown, max: number, field: string) => {
    const s = v === undefined || v === null ? '' : String(v).trim();
    if (s.length > max) throw new ConsentRuleError(`${field} is at most ${max} characters`);
    return s || null;
  };
  if (signer === 'patient') return { signer, guardianName: null, guardianRelation: null, guardianIdNumber: null, minor };
  const guardianName = text(input.guardianName, 120, 'guardianName');
  const guardianRelation = text(input.guardianRelation, 40, 'guardianRelation');
  if (!guardianName) throw new ConsentRuleError('guardianName is required when a guardian signs');
  if (!guardianRelation || !(GUARDIAN_RELATIONS as readonly string[]).includes(guardianRelation)) {
    throw new ConsentRuleError(`guardianRelation must be one of ${GUARDIAN_RELATIONS.join(', ')}`);
  }
  return { signer, guardianName, guardianRelation, guardianIdNumber: text(input.guardianIdNumber, 60, 'guardianIdNumber'), minor };
}

/** Picks the template text in the chosen language, falling back to English. */
export function localized(value: unknown, language: string): string {
  if (typeof value === 'string') return value;
  const map = (value ?? {}) as Record<string, string>;
  return map[language] || map.en || '';
}

/**
 * The exact wording the signer saw, as one canonical string. Its SHA-256 is
 * stored with the consent so a later change to the template cannot be passed
 * off as what was signed.
 */
export function consentText(t: {
  templateCode: string; version: number; language: string; title: string; content: string; legalText: string;
  procedures: string[]; photoUse: boolean;
}): string {
  return JSON.stringify([
    t.templateCode, t.version, t.language, t.title, t.content, t.legalText, [...t.procedures].sort(), t.photoUse,
  ]);
}
