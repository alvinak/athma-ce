/**
 * Tooth numbering. Data is always stored as FDI (ISO 3950) two-digit codes;
 * Universal and Palmer are display formats only.
 *
 * FDI: first digit is the quadrant (1-4 permanent, 5-8 primary, clockwise from
 * the patient's upper right), second digit is the position from the midline
 * (1-8 permanent, 1-5 primary).
 *
 * Pure functions, no Nest imports, so they can be unit-tested and copied to the
 * frontend unchanged.
 */

export type Numbering = 'FDI' | 'UNIVERSAL' | 'PALMER';
export type Quadrant = 'UR' | 'UL' | 'LL' | 'LR';
export type ToothKind = 'incisor' | 'canine' | 'premolar' | 'molar';

export class ToothNumberError extends Error {}

const QUADRANT_BY_DIGIT: Record<number, Quadrant> = {
  1: 'UR', 2: 'UL', 3: 'LL', 4: 'LR', 5: 'UR', 6: 'UL', 7: 'LL', 8: 'LR',
};

/** Every valid FDI code: 32 permanent then 20 primary. */
export const PERMANENT_TEETH: readonly number[] = [1, 2, 3, 4].flatMap((q) => [1, 2, 3, 4, 5, 6, 7, 8].map((n) => q * 10 + n));
export const PRIMARY_TEETH: readonly number[] = [5, 6, 7, 8].flatMap((q) => [1, 2, 3, 4, 5].map((n) => q * 10 + n));
export const ALL_TEETH: readonly number[] = [...PERMANENT_TEETH, ...PRIMARY_TEETH];

const VALID = new Set(ALL_TEETH);

export function isValidFdi(code: unknown): code is number {
  return typeof code === 'number' && VALID.has(code);
}

export function assertFdi(code: unknown): number {
  const n = typeof code === 'string' && /^\d{2}$/.test(code.trim()) ? Number(code.trim()) : code;
  if (!isValidFdi(n)) throw new ToothNumberError(`Invalid FDI tooth number: ${String(code)}`);
  return n;
}

export function quadrantDigit(fdi: number): number {
  return Math.floor(fdi / 10);
}

export function position(fdi: number): number {
  return fdi % 10;
}

export function isPrimary(fdi: number): boolean {
  return quadrantDigit(fdi) >= 5;
}

export function quadrantOf(fdi: number): Quadrant {
  return QUADRANT_BY_DIGIT[quadrantDigit(assertFdi(fdi))]!;
}

export function isMaxillary(fdi: number): boolean {
  const q = quadrantOf(fdi);
  return q === 'UR' || q === 'UL';
}

export function toothKind(fdi: number): ToothKind {
  const p = position(assertFdi(fdi));
  if (p <= 2) return 'incisor';
  if (p === 3) return 'canine';
  if (isPrimary(fdi)) return 'molar'; // primary 4 and 5 are molars
  return p <= 5 ? 'premolar' : 'molar';
}

export function isAnterior(fdi: number): boolean {
  return position(assertFdi(fdi)) <= 3;
}

// Universal: permanent 1-32 starting at the upper-right third molar;
// primary A-T starting at the upper-right second molar.
const PRIMARY_LETTERS = 'ABCDEFGHIJKLMNOPQRST';

export function fdiToUniversal(fdi: number): string {
  const q = quadrantDigit(assertFdi(fdi));
  const n = position(fdi);
  switch (q) {
    case 1: return String(9 - n);
    case 2: return String(8 + n);
    case 3: return String(25 - n);
    case 4: return String(24 + n);
    case 5: return PRIMARY_LETTERS[5 - n]!;
    case 6: return PRIMARY_LETTERS[4 + n]!;
    case 7: return PRIMARY_LETTERS[15 - n]!;
    default: return PRIMARY_LETTERS[14 + n]!;
  }
}

export function universalToFdi(value: string): number {
  const v = String(value).trim().toUpperCase();
  if (/^\d{1,2}$/.test(v)) {
    const u = Number(v);
    if (u >= 1 && u <= 8) return 10 + (9 - u);
    if (u >= 9 && u <= 16) return 20 + (u - 8);
    if (u >= 17 && u <= 24) return 30 + (25 - u);
    if (u >= 25 && u <= 32) return 40 + (u - 24);
  } else if (/^[A-T]$/.test(v)) {
    const i = PRIMARY_LETTERS.indexOf(v);
    if (i <= 4) return 50 + (5 - i);
    if (i <= 9) return 60 + (i - 4);
    if (i <= 14) return 70 + (15 - i);
    return 80 + (i - 14);
  }
  throw new ToothNumberError(`Invalid Universal tooth number: ${value}`);
}

// Palmer: quadrant + position, permanent 1-8, primary A-E (A = central incisor).
export function fdiToPalmer(fdi: number): string {
  const q = quadrantOf(fdi);
  const n = position(fdi);
  return `${q}${isPrimary(fdi) ? 'ABCDE'[n - 1] : n}`;
}

export function palmerToFdi(value: string): number {
  const m = /^(UR|UL|LL|LR)([1-8]|[A-E])$/.exec(String(value).trim().toUpperCase());
  if (!m) throw new ToothNumberError(`Invalid Palmer tooth number: ${value}`);
  const base = { UR: 1, UL: 2, LL: 3, LR: 4 }[m[1] as Quadrant];
  const pos = m[2]!;
  return /\d/.test(pos) ? base * 10 + Number(pos) : (base + 4) * 10 + ('ABCDE'.indexOf(pos) + 1);
}

export function formatTooth(fdi: number, numbering: Numbering): string {
  if (numbering === 'UNIVERSAL') return fdiToUniversal(fdi);
  if (numbering === 'PALMER') return fdiToPalmer(fdi);
  return String(assertFdi(fdi));
}

export function parseTooth(value: string, numbering: Numbering): number {
  if (numbering === 'UNIVERSAL') return universalToFdi(value);
  if (numbering === 'PALMER') return palmerToFdi(value);
  return assertFdi(value);
}

export function isNumbering(v: unknown): v is Numbering {
  return v === 'FDI' || v === 'UNIVERSAL' || v === 'PALMER';
}
