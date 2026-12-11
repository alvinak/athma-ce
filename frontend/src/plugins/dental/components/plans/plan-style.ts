import type { BadgeTone } from '@/components/ui/tone-badge';
import type { PlanItemStatus, PlanStatus, PlanUrgency } from '../../types';

export const PLAN_STATUS: Record<PlanStatus, { label: string; tone: BadgeTone }> = {
  draft: { label: 'Draft', tone: 'slate' },
  pending_approval: { label: 'Awaiting approval', tone: 'amber' },
  approved: { label: 'Approved', tone: 'sky' },
  presented: { label: 'Presented', tone: 'blue' },
  accepted: { label: 'Accepted', tone: 'green' },
  partially_accepted: { label: 'Partly accepted', tone: 'green' },
  declined: { label: 'Declined', tone: 'red' },
  in_progress: { label: 'In progress', tone: 'violet' },
  completed: { label: 'Completed', tone: 'emerald' },
  superseded: { label: 'Superseded', tone: 'slate' },
  cancelled: { label: 'Cancelled', tone: 'slate' },
};

export const ITEM_STATUS: Record<PlanItemStatus, { label: string; tone: BadgeTone }> = {
  proposed: { label: 'Proposed', tone: 'slate' },
  accepted: { label: 'Accepted', tone: 'green' },
  declined: { label: 'Declined', tone: 'red' },
  deferred: { label: 'Deferred', tone: 'amber' },
  ordered: { label: 'Ordered', tone: 'violet' },
  completed: { label: 'Completed', tone: 'emerald' },
  cancelled: { label: 'Cancelled', tone: 'slate' },
};

export const URGENCY: Record<PlanUrgency, { label: string; tone: BadgeTone }> = {
  urgent: { label: 'Urgent', tone: 'red' },
  soon: { label: 'Soon', tone: 'amber' },
  routine: { label: 'Routine', tone: 'slate' },
  elective: { label: 'Elective', tone: 'sky' },
};

export const PRICE_SOURCE: Record<string, string> = {
  fee_schedule: 'fee schedule', list_price: 'list price', manual: 'set by hand', none: 'no price',
};

/** Major-unit text from an input → minor units; '' → null. */
export function parseMoney(text: string): number | null | 'invalid' {
  const t = text.trim();
  if (!t) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return 'invalid';
  return Math.round(Number(t) * 100);
}

export const minorToText = (minor: number | null | undefined) => (minor === null || minor === undefined ? '' : (minor / 100).toFixed(2));
