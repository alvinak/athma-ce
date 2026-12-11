import type { BadgeTone } from '@/components/ui/tone-badge';

export const LAB_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  draft: { label: 'Draft', tone: 'slate' },
  sent: { label: 'At the lab', tone: 'blue' },
  received: { label: 'Received', tone: 'violet' },
  tried_in: { label: 'Tried in', tone: 'indigo' },
  fitted: { label: 'Fitted', tone: 'emerald' },
  remade: { label: 'Remade', tone: 'amber' },
  cancelled: { label: 'Cancelled', tone: 'slate' },
};

export const LAB_EVENT: Record<string, string> = {
  created: 'Created', remake_created: 'Created as a remake', send: 'Sent to the lab', receive: 'Received from the lab', try_in: 'Tried in',
  fit: 'Fitted', remake: 'Sent for a remake', cancel: 'Cancelled', charge: 'Lab fee charged',
};

/** Shade codes are upper case (A3.5, BL2); material and work type codes are snake case. */
export const shadeLabel = (s: string | null) => s ?? '—';

export const dateText = (d: string | null) =>
  d ? new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
