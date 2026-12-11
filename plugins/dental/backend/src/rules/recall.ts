/**
 * Recall rules: which completed procedures set a recall, when it falls due,
 * how a recall's urgency is shown, and the contact log vocabulary. Pure: no I/O.
 */

export class RecallRuleError extends Error {}

export const RECALL_KINDS = ['hygiene', 'perio_maintenance', 'exam', 'ortho_review', 'implant_review', 'other'] as const;
export type RecallKind = (typeof RECALL_KINDS)[number];

export const RECALL_STATUSES = ['due', 'booked', 'completed', 'cancelled'] as const;
export type RecallStatus = (typeof RECALL_STATUSES)[number];

export const CONTACT_METHODS = ['phone', 'sms', 'email', 'whatsapp', 'in_person', 'letter'] as const;
export const CONTACT_OUTCOMES = ['booked', 'will_call_back', 'declined', 'no_answer', 'left_message', 'wrong_number'] as const;

/**
 * Completing one of these sets (or moves) the patient's recall of that kind.
 * `months: null` uses `dental.recall.default_interval_months`. When one visit
 * completes several, the one listed first wins: perio maintenance replaces the
 * hygiene recall, which replaces the exam recall.
 */
export const RECALL_TRIGGERS: ReadonlyArray<{ codes: readonly string[]; kind: RecallKind; months: number | null }> = [
  { codes: ['D-4910', 'D-4341', 'D-4342', 'D-4355', 'D-4260'], kind: 'perio_maintenance', months: 3 },
  { codes: ['D-1110', 'D-1120'], kind: 'hygiene', months: null },
  { codes: ['D-0120', 'D-0150', 'D-0180'], kind: 'exam', months: null },
  { codes: ['D-8670'], kind: 'ortho_review', months: 1 },
];

/** Kinds a newer recall replaces: an open recall of these kinds is closed when this one is set. */
export const REPLACES: Record<RecallKind, RecallKind[]> = {
  perio_maintenance: ['perio_maintenance', 'hygiene', 'exam'],
  hygiene: ['hygiene', 'exam'],
  exam: ['exam'],
  ortho_review: ['ortho_review'],
  implant_review: ['implant_review'],
  other: [],
};

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** `YYYY-MM-DD` plus whole months; the 31st of a short month becomes its last day. */
export function addMonths(date: string, months: number): string {
  if (!isDate(date)) throw new RecallRuleError(`Not a date: ${date}`);
  if (!Number.isInteger(months) || months < 1 || months > 60) throw new RecallRuleError('A recall interval is 1–60 months');
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  const total = (m - 1) + months;
  const year = y + Math.floor(total / 12);
  const month = total % 12; // 0-based
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(d, last);
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The recall a set of completed procedure codes sets, if any. */
export function recallFor(codes: readonly string[], defaultMonths: number): { kind: RecallKind; months: number } | null {
  for (const t of RECALL_TRIGGERS) {
    if (codes.some((c) => t.codes.includes(c))) return { kind: t.kind, months: t.months ?? defaultMonths };
  }
  return null;
}

export type RecallUrgency = 'overdue' | 'due_soon' | 'later' | 'closed';

/** How an open recall reads today: overdue, due within `soonDays`, or later. */
export function recallUrgency(status: string, dueDate: string, today: string, soonDays = 30): RecallUrgency {
  if (status !== 'due') return 'closed';
  if (dueDate < today) return 'overdue';
  const soon = new Date(`${today}T00:00:00Z`);
  soon.setUTCDate(soon.getUTCDate() + soonDays);
  return dueDate <= soon.toISOString().slice(0, 10) ? 'due_soon' : 'later';
}

/** Checks a hand-made recall. */
export function validateRecall(input: Record<string, unknown>): { kind: RecallKind; dueDate: string; notes: string | null } {
  const kind = String(input.kind ?? '');
  if (!(RECALL_KINDS as readonly string[]).includes(kind)) throw new RecallRuleError(`kind must be one of ${RECALL_KINDS.join(', ')}`);
  const dueDate = String(input.dueDate ?? '');
  if (!isDate(dueDate)) throw new RecallRuleError('dueDate must be YYYY-MM-DD');
  const notes = input.notes === undefined || input.notes === null ? '' : String(input.notes).trim();
  if (notes.length > 1000) throw new RecallRuleError('Notes are at most 1000 characters');
  return { kind: kind as RecallKind, dueDate, notes: notes || null };
}

/** Checks a contact attempt. */
export function validateContact(input: Record<string, unknown>): { method: string; outcome: string; note: string | null } {
  const method = String(input.method ?? '');
  if (!(CONTACT_METHODS as readonly string[]).includes(method)) throw new RecallRuleError(`method must be one of ${CONTACT_METHODS.join(', ')}`);
  const outcome = String(input.outcome ?? '');
  if (!(CONTACT_OUTCOMES as readonly string[]).includes(outcome)) throw new RecallRuleError(`outcome must be one of ${CONTACT_OUTCOMES.join(', ')}`);
  const note = input.note === undefined || input.note === null ? '' : String(input.note).trim();
  if (note.length > 1000) throw new RecallRuleError('A note is at most 1000 characters');
  return { method, outcome, note: note || null };
}
