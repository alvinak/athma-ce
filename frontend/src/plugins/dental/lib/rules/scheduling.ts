/**
 * Chair scheduling rules: how long a visit takes, free-time arithmetic,
 * slot finding, emergency hold release and the waitlist vocabulary.
 * Times are epoch milliseconds or ISO strings; pure: no I/O.
 */

export class SchedulingRuleError extends Error {}

export const SLOT_STEP_MINUTES = 5;
const MINUTE = 60_000;

export interface DurationInput {
  code: string;
  prepMinutes: number;
  baseMinutes: number;
  perToothMinutes: number;
  cleanupMinutes: number;
  /** Teeth the procedure is done on (0 for mouth, quadrant or arch work). */
  teeth: number;
}

export interface DurationQuote {
  /** Chair set-up before the patient sits. */
  prepMinutes: number;
  /** Time with the patient: base plus per-tooth time of every procedure. */
  procedureMinutes: number;
  /** Chair turnover after the patient leaves. */
  cleanupMinutes: number;
  /** prep + procedure + cleanup. */
  totalMinutes: number;
  lines: Array<{ code: string; minutes: number }>;
}

export const roundUp = (minutes: number, step = SLOT_STEP_MINUTES) => Math.ceil(minutes / step) * step;

/**
 * The chair time a visit needs. Procedures done in one sitting share the
 * set-up and the cleanup (the longest of each is used); their own times add
 * up. A procedure that charges per tooth counts at least one tooth. With no
 * procedures the visit is `fallbackMinutes` long. Everything is rounded up to
 * 5 minutes.
 */
export function quoteDuration(items: DurationInput[], opts: { defaultCleanupMinutes: number; fallbackMinutes?: number }): DurationQuote {
  const lines = items.map((i) => {
    const teeth = i.perToothMinutes > 0 ? Math.max(1, i.teeth) : i.teeth;
    return { code: i.code, minutes: Math.max(0, i.baseMinutes) + Math.max(0, i.perToothMinutes) * teeth };
  });
  const procedure = items.length ? lines.reduce((t, l) => t + l.minutes, 0) : opts.fallbackMinutes ?? 30;
  const prep = items.reduce((m, i) => Math.max(m, i.prepMinutes), 0);
  const ownCleanup = items.reduce((m, i) => Math.max(m, i.cleanupMinutes), 0);
  const cleanup = ownCleanup > 0 ? ownCleanup : Math.max(0, opts.defaultCleanupMinutes);
  const quote = {
    prepMinutes: roundUp(prep),
    procedureMinutes: roundUp(Math.max(procedure, SLOT_STEP_MINUTES)),
    cleanupMinutes: roundUp(cleanup),
  };
  return { ...quote, totalMinutes: quote.prepMinutes + quote.procedureMinutes + quote.cleanupMinutes, lines };
}

export interface Interval { start: number; end: number }

const sorted = (xs: Interval[]) => xs.filter((x) => x.end > x.start).sort((a, b) => a.start - b.start);

/** Joins overlapping or touching intervals. */
export function merge(xs: Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const x of sorted(xs)) {
    const last = out[out.length - 1];
    if (last && x.start <= last.end) last.end = Math.max(last.end, x.end);
    else out.push({ ...x });
  }
  return out;
}

/** Time in both lists. */
export function intersect(a: Interval[], b: Interval[]): Interval[] {
  const A = merge(a); const B = merge(b);
  const out: Interval[] = [];
  let i = 0; let j = 0;
  while (i < A.length && j < B.length) {
    const a = A[i]!; const b = B[j]!;
    const start = Math.max(a.start, b.start);
    const end = Math.min(a.end, b.end);
    if (end > start) out.push({ start, end });
    if (a.end < b.end) i++; else j++;
  }
  return out;
}

/** `free` minus `busy`. */
export function subtract(free: Interval[], busy: Interval[]): Interval[] {
  let out = merge(free);
  for (const b of merge(busy)) {
    out = out.flatMap((f) => {
      if (b.end <= f.start || b.start >= f.end) return [f];
      const parts: Interval[] = [];
      if (b.start > f.start) parts.push({ start: f.start, end: b.start });
      if (b.end < f.end) parts.push({ start: b.end, end: f.end });
      return parts;
    });
  }
  return out;
}

export const overlaps = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end;

/**
 * Start times (on the 5-minute grid) where a visit fits: the chair must be
 * free from `start - prep` to `start + procedure + cleanup`, the dentist from
 * `start` to `start + procedure`. Nothing starts before `notBefore`.
 */
export function findStarts(opts: {
  chairFree: Interval[];
  dentistFree: Interval[];
  quote: Pick<DurationQuote, 'prepMinutes' | 'procedureMinutes' | 'cleanupMinutes'>;
  notBefore?: number;
  limit?: number;
}): number[] {
  const prep = opts.quote.prepMinutes * MINUTE;
  const proc = opts.quote.procedureMinutes * MINUTE;
  const cleanup = opts.quote.cleanupMinutes * MINUTE;
  const step = SLOT_STEP_MINUTES * MINUTE;
  const chair = merge(opts.chairFree);
  const dentist = merge(opts.dentistFree);
  const inside = (xs: Interval[], s: number, e: number) => xs.some((x) => x.start <= s && e <= x.end);
  const out: number[] = [];
  for (const c of chair) {
    let t = Math.ceil((c.start + prep) / step) * step;
    for (; t + proc + cleanup <= c.end; t += step) {
      if (opts.notBefore !== undefined && t < opts.notBefore) continue;
      if (!inside(dentist, t, t + proc)) continue;
      out.push(t);
      if (opts.limit && out.length >= opts.limit) return out;
    }
  }
  return out;
}

/** When an unused emergency hold goes back to normal booking. */
export function holdReleaseAt(holdStartMs: number, releaseMinutesBefore: number): number {
  return holdStartMs - Math.max(0, releaseMinutesBefore) * MINUTE;
}

export const WAITLIST_STATUSES = ['waiting', 'offered', 'booked', 'removed'] as const;
export const DAY_PARTS = ['morning', 'afternoon', 'evening'] as const;
export type DayPart = (typeof DAY_PARTS)[number];

/** Morning before 12:00, afternoon 12:00–17:00, evening after (local wall-clock hour). */
export const dayPart = (hour: number): DayPart => (hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening');

/** Checks a waitlist entry. */
export function validateWaitlist(input: Record<string, unknown>): {
  procedureCodes: string[]; durationMinutes: number | null; earliestDate: string | null; latestDate: string | null;
  dayParts: DayPart[]; priority: 'routine' | 'soon' | 'urgent'; notes: string | null;
} {
  const isDate = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  const codes = Array.isArray(input.procedureCodes) ? [...new Set(input.procedureCodes.map(String))] : [];
  if (codes.length > 10) throw new SchedulingRuleError('At most 10 procedures');
  const duration = input.durationMinutes === undefined || input.durationMinutes === null || input.durationMinutes === '' ? null : Number(input.durationMinutes);
  if (duration !== null && (!Number.isInteger(duration) || duration < 5 || duration > 480)) throw new SchedulingRuleError('durationMinutes must be 5–480');
  const earliest = input.earliestDate ? String(input.earliestDate) : null;
  const latest = input.latestDate ? String(input.latestDate) : null;
  if (earliest !== null && !isDate(earliest)) throw new SchedulingRuleError('earliestDate must be YYYY-MM-DD');
  if (latest !== null && !isDate(latest)) throw new SchedulingRuleError('latestDate must be YYYY-MM-DD');
  if (earliest && latest && latest < earliest) throw new SchedulingRuleError('latestDate is before earliestDate');
  const parts = Array.isArray(input.dayParts) ? [...new Set(input.dayParts.map(String))] : [];
  for (const p of parts) if (!(DAY_PARTS as readonly string[]).includes(p)) throw new SchedulingRuleError(`dayParts must be ${DAY_PARTS.join(', ')}`);
  const priority = String(input.priority ?? 'routine');
  if (!['routine', 'soon', 'urgent'].includes(priority)) throw new SchedulingRuleError('priority must be routine, soon or urgent');
  const notes = input.notes ? String(input.notes).trim() : '';
  if (notes.length > 1000) throw new SchedulingRuleError('Notes are at most 1000 characters');
  return {
    procedureCodes: codes, durationMinutes: duration, earliestDate: earliest, latestDate: latest,
    dayParts: parts as DayPart[], priority: priority as 'routine' | 'soon' | 'urgent', notes: notes || null,
  };
}

// ─── Facility time ──────────────────────────────────────────────────────────

/** Wall-clock parts of an instant in a timezone (IANA name; invalid names fall back to UTC). */
export function zonedParts(ms: number, timeZone: string): { date: string; hour: number; minute: number; weekday: number } {
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
  } catch {
    fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
  }
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday ?? '');
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute), weekday };
}

/** Splits `YYYY-MM-DD` (or `HH:MM`) into numbers. */
const nums = (s: string): [number, number, number] => {
  const [a = 0, b = 0, c = 0] = s.split(/[-:]/).map(Number);
  return [a, b, c];
};

/** Offset of the timezone from UTC at an instant, in ms (local − UTC). */
function offsetAt(ms: number, timeZone: string): number {
  const z = zonedParts(ms, timeZone);
  const [y, m, d] = nums(z.date);
  const local = Date.UTC(y, m - 1, d, z.hour, z.minute);
  return local - Math.floor(ms / MINUTE) * MINUTE;
}

/** The instant a local wall-clock time happens in the timezone. */
export function zonedTime(date: string, hhmm: string, timeZone: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(hhmm)) throw new SchedulingRuleError('Expected YYYY-MM-DD and HH:MM');
  const [y, m, d] = nums(date);
  const [h, mi] = nums(hhmm);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let t = guess - offsetAt(guess, timeZone);
  t = guess - offsetAt(t, timeZone); // second pass settles DST edges
  return t;
}

/** Start and end (exclusive) of a local day in the timezone. */
export function zonedDay(date: string, timeZone: string): Interval {
  const start = zonedTime(date, '00:00', timeZone);
  const [y, m, d] = nums(date);
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  return { start, end: zonedTime(next, '00:00', timeZone) };
}

// ─── Chairs, hours and the board ────────────────────────────────────────────

export interface WeeklyHours { dayOfWeek: number; startTime: string; endTime: string }

/** Checks a chair's weekly opening hours: day 0 (Sunday)–6, HH:MM, start before end, no overlap on a day. */
export function validateHours(input: unknown): WeeklyHours[] {
  if (!Array.isArray(input)) throw new SchedulingRuleError('hours must be a list');
  if (input.length > 21) throw new SchedulingRuleError('At most 21 opening periods');
  const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
  const out = input.map((h: Record<string, unknown>) => {
    const dayOfWeek = Number(h?.dayOfWeek);
    const startTime = String(h?.startTime ?? '').slice(0, 5);
    const endTime = String(h?.endTime ?? '').slice(0, 5);
    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) throw new SchedulingRuleError('dayOfWeek must be 0 (Sunday) to 6');
    if (!hhmm.test(startTime) || !hhmm.test(endTime)) throw new SchedulingRuleError('Times must be HH:MM');
    if (endTime <= startTime) throw new SchedulingRuleError('An opening period must end after it starts');
    return { dayOfWeek, startTime, endTime };
  }).sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startTime.localeCompare(b.startTime));
  for (let i = 1; i < out.length; i++) {
    const cur = out[i]!; const prev = out[i - 1]!;
    if (cur.dayOfWeek === prev.dayOfWeek && cur.startTime < prev.endTime) {
      throw new SchedulingRuleError('Opening periods overlap on the same day');
    }
  }
  return out;
}

export const CHAIR_CAPABILITIES = ['general', 'hygiene', 'surgery', 'endo', 'ortho', 'pedo', 'imaging', 'implant'] as const;

/** Checks the plugin's own chair fields (name and code also go to the Foundation space). */
export function validateChair(input: Record<string, unknown>, partial: boolean): {
  name?: string; code?: string | null; color?: string | null; sortOrder?: number; defaultCleanupMinutes?: number | null; capabilities?: string[]; active?: boolean;
} {
  const out: ReturnType<typeof validateChair> = {};
  const has = (k: string) => !partial || k in input;
  if (has('name')) {
    const name = String(input.name ?? '').trim();
    if (!name) throw new SchedulingRuleError('name is required');
    if (name.length > 100) throw new SchedulingRuleError('name is at most 100 characters');
    out.name = name;
  }
  if (has('code')) {
    const code = input.code === undefined || input.code === null ? '' : String(input.code).trim();
    if (code.length > 30) throw new SchedulingRuleError('code is at most 30 characters');
    out.code = code || null;
  }
  if (has('color')) {
    const color = input.color === undefined || input.color === null ? '' : String(input.color).trim();
    if (color && !/^[a-z]{3,20}$|^#[0-9a-fA-F]{6}$/.test(color)) throw new SchedulingRuleError('color must be a colour name or #RRGGBB');
    out.color = color || null;
  }
  if (has('sortOrder')) {
    const n = input.sortOrder === undefined || input.sortOrder === null || input.sortOrder === '' ? 0 : Number(input.sortOrder);
    if (!Number.isInteger(n) || n < 0 || n > 999) throw new SchedulingRuleError('sortOrder must be 0–999');
    out.sortOrder = n;
  }
  if (has('defaultCleanupMinutes')) {
    const v = input.defaultCleanupMinutes;
    const n = v === undefined || v === null || v === '' ? null : Number(v);
    if (n !== null && (!Number.isInteger(n) || n < 0 || n > 120)) throw new SchedulingRuleError('defaultCleanupMinutes must be 0–120');
    out.defaultCleanupMinutes = n;
  }
  if (has('capabilities')) {
    const caps = Array.isArray(input.capabilities) ? [...new Set(input.capabilities.map(String))] : [];
    for (const c of caps) if (!(CHAIR_CAPABILITIES as readonly string[]).includes(c)) throw new SchedulingRuleError(`capabilities must be from ${CHAIR_CAPABILITIES.join(', ')}`);
    out.capabilities = caps;
  }
  if (partial && 'active' in input) out.active = input.active === true || input.active === 'true';
  return out;
}

export const VISIT_TYPES = ['dental_visit', 'dental_emergency', 'dental_recall', 'dental_procedure'] as const;
export type VisitType = (typeof VISIT_TYPES)[number];

export type BoardAction = 'confirm' | 'check_in' | 'start' | 'complete' | 'no_show' | 'cancel' | 'reschedule';

/** Core status each board action moves to (cancel and reschedule have their own routes). */
export const ACTION_STATUS: Partial<Record<BoardAction, string>> = {
  confirm: 'confirmed', check_in: 'checked_in', start: 'in_progress', complete: 'completed', no_show: 'no_show',
};

/** What the board offers for an appointment in a core status (matches core's allowed transitions). */
export function boardActions(status: string): BoardAction[] {
  switch (status) {
    case 'scheduled': return ['confirm', 'check_in', 'no_show', 'reschedule', 'cancel'];
    case 'confirmed': return ['check_in', 'no_show', 'reschedule', 'cancel'];
    case 'checked_in': return ['start', 'no_show'];
    case 'in_progress': return ['complete'];
    default: return [];
  }
}
