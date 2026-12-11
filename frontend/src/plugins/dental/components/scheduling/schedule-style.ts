import type { BadgeTone } from '@/components/ui/tone-badge';
import type { BoardAction } from '../../lib/rules/scheduling';

export const VISIT_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  scheduled: { label: 'Booked', tone: 'slate' },
  confirmed: { label: 'Confirmed', tone: 'blue' },
  checked_in: { label: 'Checked in', tone: 'amber' },
  in_progress: { label: 'In chair', tone: 'violet' },
  completed: { label: 'Completed', tone: 'emerald' },
  no_show: { label: 'No-show', tone: 'red' },
  cancelled: { label: 'Cancelled', tone: 'slate' },
};

export const ACTION_LABEL: Record<BoardAction, string> = {
  confirm: 'Confirm',
  check_in: 'Check in',
  start: 'Seat in chair',
  complete: 'Complete',
  no_show: 'No-show',
  cancel: 'Cancel',
  reschedule: 'Move',
};

export const VISIT_TYPE_LABEL: Record<string, string> = {
  dental_visit: 'Visit',
  dental_emergency: 'Emergency',
  dental_recall: 'Recall',
  dental_procedure: 'Procedure',
};

export const RECALL_KIND_LABEL: Record<string, string> = {
  hygiene: 'Hygiene',
  perio_maintenance: 'Perio maintenance',
  exam: 'Exam',
  ortho_review: 'Ortho review',
  implant_review: 'Implant review',
  other: 'Other',
};

export const URGENCY: Record<string, { label: string; tone: BadgeTone }> = {
  overdue: { label: 'Overdue', tone: 'red' },
  due_soon: { label: 'Due soon', tone: 'amber' },
  later: { label: 'Later', tone: 'slate' },
  closed: { label: 'Closed', tone: 'slate' },
};

export const PRIORITY: Record<string, { label: string; tone: BadgeTone }> = {
  urgent: { label: 'Urgent', tone: 'red' },
  soon: { label: 'Soon', tone: 'amber' },
  routine: { label: 'Routine', tone: 'slate' },
};

const CHAIR_TONES: readonly BadgeTone[] = ['sky', 'teal', 'violet', 'emerald', 'amber', 'rose', 'indigo', 'cyan'];

/** A chair's colour as a badge tone (named colours pass through; anything else gets a stable pick). */
export function chairTone(color: string | null, index: number): BadgeTone {
  if (color && (CHAIR_TONES as readonly string[]).includes(color)) return color as BadgeTone;
  return CHAIR_TONES[index % CHAIR_TONES.length] ?? 'slate';
}

export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Wall-clock time of an instant in the facility timezone, e.g. 09:05. */
export function timeIn(iso: string | number, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
  } catch {
    return new Date(iso).toISOString().slice(11, 16);
  }
}

/** Date and time of an instant in the facility timezone. */
export function dateTimeIn(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, { timeZone, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}

/** `YYYY-MM-DD` shifted by whole days. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
