/**
 * Treatment plan rules: plan and item status flow, patient decisions with
 * alternative groups, and estimate maths in minor units. Pure: no I/O.
 */

export class PlanRuleError extends Error {}

export const PLAN_STATUSES = [
  'draft', 'pending_approval', 'approved', 'presented',
  'accepted', 'partially_accepted', 'declined',
  'in_progress', 'completed', 'superseded', 'cancelled',
] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

export const ITEM_STATUSES = ['proposed', 'accepted', 'declined', 'deferred', 'ordered', 'completed', 'cancelled'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const DECISIONS = ['accepted', 'declined', 'deferred'] as const;
export type Decision = (typeof DECISIONS)[number];

export const URGENCIES = ['urgent', 'soon', 'routine', 'elective'] as const;
export type Urgency = (typeof URGENCIES)[number];

/** Statuses in which the patient's decisions are recorded or changed. */
const DECIDABLE: ReadonlySet<PlanStatus> = new Set(['presented', 'accepted', 'partially_accepted', 'declined']);
/** Statuses in which accepted items can be turned into procedures. */
const ORDERABLE: ReadonlySet<PlanStatus> = new Set(['accepted', 'partially_accepted', 'in_progress']);
/** Statuses that end a plan. */
export const CLOSED_PLAN: ReadonlySet<PlanStatus> = new Set(['completed', 'superseded', 'cancelled']);

export type PlanAction = 'edit' | 'submit' | 'approve' | 'reject' | 'present' | 'decide' | 'order' | 'revise' | 'cancel';

const ACTION_FROM: Record<PlanAction, ReadonlySet<PlanStatus>> = {
  edit: new Set(['draft']),
  submit: new Set(['draft']),
  approve: new Set(['pending_approval']),
  reject: new Set(['pending_approval']),
  present: new Set(['approved']),
  decide: DECIDABLE,
  order: ORDERABLE,
  revise: new Set(['draft', 'pending_approval', 'approved', 'presented', 'accepted', 'partially_accepted', 'declined', 'in_progress']),
  cancel: new Set(['draft', 'pending_approval', 'approved', 'presented', 'accepted', 'partially_accepted', 'declined', 'in_progress']),
};

const ACTION_TEXT: Record<PlanAction, string> = {
  edit: 'edited', submit: 'submitted', approve: 'approved', reject: 'rejected', present: 'presented',
  decide: 'given patient decisions', order: 'ordered from', revise: 'revised', cancel: 'cancelled',
};

/** Throws unless the action is allowed from the plan's status. */
export function assertPlanAction(status: PlanStatus, action: PlanAction): void {
  if (!ACTION_FROM[action].has(status)) {
    const name = status.replace(/_/g, ' ');
    throw new PlanRuleError(`${/^[aeiou]/.test(name) ? 'An' : 'A'} ${name} plan cannot be ${ACTION_TEXT[action]}`);
  }
}

/** Approval is needed when a threshold is set (> 0) and the highest possible total is above it. */
export function needsApproval(totalMaxMinor: number, thresholdMinor: number): boolean {
  return thresholdMinor > 0 && totalMaxMinor > thresholdMinor;
}

// ─── Estimate ────────────────────────────────────────────────────────────────

export interface PricedItem {
  id: string;
  phase: number;
  status: ItemStatus;
  alternativeGroup: string | null;
  toothScope: string;
  teeth: number[];
  unitPriceMinor: number | null;
  discountMinor: number;
}

/** How many units an item is billed as: one per tooth for multi-tooth items, otherwise one. */
export function itemQuantity(toothScope: string, teeth: number[]): number {
  return toothScope === 'multi_tooth' ? Math.max(1, teeth.length) : 1;
}

export interface ItemAmounts { quantity: number; grossMinor: number; discountMinor: number; netMinor: number }

export function itemAmounts(item: Pick<PricedItem, 'toothScope' | 'teeth' | 'unitPriceMinor' | 'discountMinor'>): ItemAmounts {
  const quantity = itemQuantity(item.toothScope, item.teeth);
  const grossMinor = (item.unitPriceMinor ?? 0) * quantity;
  const discountMinor = Math.min(Math.max(0, item.discountMinor), grossMinor);
  return { quantity, grossMinor, discountMinor, netMinor: grossMinor - discountMinor };
}

export interface EstimateTotals {
  /** Lowest total: the cheapest option of every alternative group. */
  totalMinMinor: number;
  /** Highest total: the dearest option of every alternative group. */
  totalMaxMinor: number;
  /** Items the patient accepted (including ordered and completed). */
  acceptedMinor: number;
  completedMinor: number;
  unpricedItems: number;
  phases: Array<{ phase: number; totalMinMinor: number; totalMaxMinor: number }>;
}

const IN_ESTIMATE: ReadonlySet<ItemStatus> = new Set(['proposed', 'accepted', 'deferred', 'ordered', 'completed']);
const ACCEPTED_PATH: ReadonlySet<ItemStatus> = new Set(['accepted', 'ordered', 'completed']);

/**
 * Plan totals. Declined and cancelled items are left out. Items that share an
 * alternative group count once: the cheapest for the minimum, the dearest for
 * the maximum (all in minor units, so no rounding).
 */
export function estimateTotals(items: PricedItem[]): EstimateTotals {
  const counted = items.filter((i) => IN_ESTIMATE.has(i.status));
  const range = (list: PricedItem[]) => {
    let min = 0;
    let max = 0;
    const groups = new Map<string, number[]>();
    for (const i of list) {
      const net = itemAmounts(i).netMinor;
      if (!i.alternativeGroup) { min += net; max += net; continue; }
      groups.set(i.alternativeGroup, [...(groups.get(i.alternativeGroup) ?? []), net]);
    }
    for (const nets of groups.values()) { min += Math.min(...nets); max += Math.max(...nets); }
    return { min, max };
  };
  const all = range(counted);
  const phases = [...new Set(counted.map((i) => i.phase))].sort((a, b) => a - b).map((phase) => {
    const r = range(counted.filter((i) => i.phase === phase));
    return { phase, totalMinMinor: r.min, totalMaxMinor: r.max };
  });
  const sum = (pred: (i: PricedItem) => boolean) => items.filter(pred).reduce((s, i) => s + itemAmounts(i).netMinor, 0);
  return {
    totalMinMinor: all.min,
    totalMaxMinor: all.max,
    acceptedMinor: sum((i) => ACCEPTED_PATH.has(i.status)),
    completedMinor: sum((i) => i.status === 'completed'),
    unpricedItems: counted.filter((i) => i.unitPriceMinor === null).length,
    phases,
  };
}

// ─── Patient decisions ───────────────────────────────────────────────────────

export interface DecisionItem { id: string; status: ItemStatus; alternativeGroup: string | null }

/**
 * Applies the patient's decisions. Every proposed item (and every item already
 * decided, when decisions are changed) needs a decision; at most one option of
 * an alternative group can be accepted. Returns the new item statuses and the
 * resulting plan status.
 */
export function applyDecisions(
  items: DecisionItem[],
  decisions: Array<{ itemId: string; decision: string }>,
): { statuses: Map<string, Decision>; planStatus: 'accepted' | 'partially_accepted' | 'declined' } {
  const open = items.filter((i) => i.status === 'proposed' || (DECISIONS as readonly string[]).includes(i.status));
  if (items.some((i) => i.status === 'ordered' || i.status === 'completed')) {
    throw new PlanRuleError('Decisions cannot change once treatment from the plan has started; revise the plan instead');
  }
  if (open.length === 0) throw new PlanRuleError('The plan has no items to decide');
  const byId = new Map(open.map((i) => [i.id, i]));
  const statuses = new Map<string, Decision>();
  for (const d of decisions) {
    if (!byId.has(d.itemId)) throw new PlanRuleError(`Item ${d.itemId} is not an open item of this plan`);
    if (!(DECISIONS as readonly string[]).includes(d.decision)) throw new PlanRuleError('decision must be accepted, declined or deferred');
    if (statuses.has(d.itemId)) throw new PlanRuleError(`Item ${d.itemId} has two decisions`);
    statuses.set(d.itemId, d.decision as Decision);
  }
  const missing = open.filter((i) => !statuses.has(i.id));
  if (missing.length) throw new PlanRuleError(`Every item needs a decision (${missing.length} missing)`);

  const acceptedPerGroup = new Map<string, number>();
  for (const i of open) {
    if (i.alternativeGroup && statuses.get(i.id) === 'accepted') {
      const n = (acceptedPerGroup.get(i.alternativeGroup) ?? 0) + 1;
      if (n > 1) throw new PlanRuleError(`Only one option of alternative group "${i.alternativeGroup}" can be accepted`);
      acceptedPerGroup.set(i.alternativeGroup, n);
    }
  }

  // A unit is a plain item or a whole alternative group (accepted when one option is).
  const units = new Map<string, boolean>();
  for (const i of open) {
    const key = i.alternativeGroup ? `g:${i.alternativeGroup}` : `i:${i.id}`;
    units.set(key, (units.get(key) ?? false) || statuses.get(i.id) === 'accepted');
  }
  const accepted = [...units.values()].filter(Boolean).length;
  const planStatus = accepted === 0 ? 'declined' : accepted === units.size ? 'accepted' : 'partially_accepted';
  return { statuses, planStatus };
}

/** Plan status after an item's procedure is ordered, completed or cancelled. */
export function progressStatus(current: PlanStatus, items: Array<{ status: ItemStatus }>): PlanStatus {
  if (CLOSED_PLAN.has(current) || !ORDERABLE.has(current)) return current;
  const started = items.some((i) => i.status === 'ordered' || i.status === 'completed');
  const outstanding = items.some((i) => i.status === 'accepted' || i.status === 'ordered');
  if (started && !outstanding) return 'completed';
  return started ? 'in_progress' : current;
}

// ─── Items ───────────────────────────────────────────────────────────────────

export interface ItemInput {
  phase: number;
  urgency: Urgency;
  alternativeGroup: string | null;
  discountMinor: number;
  notes: string | null;
}

/** Checks the non-site fields of a plan item (the site is checked against the catalogue entry separately). */
export function validateItemFields(input: Record<string, unknown>, phases: number[]): ItemInput {
  const phase = input.phase === undefined || input.phase === null ? (phases[0] ?? 1) : Number(input.phase);
  if (!Number.isInteger(phase) || !phases.includes(phase)) {
    throw new PlanRuleError(`phase must be one of the plan's phases (${phases.join(', ') || 'none'})`);
  }
  const urgency = String(input.urgency ?? 'routine') as Urgency;
  if (!URGENCIES.includes(urgency)) throw new PlanRuleError('urgency must be urgent, soon, routine or elective');
  const groupRaw = input.alternativeGroup === undefined || input.alternativeGroup === null ? '' : String(input.alternativeGroup).trim();
  if (groupRaw.length > 40) throw new PlanRuleError('alternativeGroup is at most 40 characters');
  const discountMinor = input.discountMinor === undefined || input.discountMinor === null ? 0 : Number(input.discountMinor);
  if (!Number.isInteger(discountMinor) || discountMinor < 0) throw new PlanRuleError('discountMinor must be a whole number ≥ 0 (minor units)');
  const notesRaw = input.notes === undefined || input.notes === null ? '' : String(input.notes).trim();
  if (notesRaw.length > 2000) throw new PlanRuleError('notes are at most 2000 characters');
  return { phase, urgency, alternativeGroup: groupRaw || null, discountMinor, notes: notesRaw || null };
}

/** Checks a phase list: 1..n in order, each with a name. */
export function validatePhases(input: unknown): Array<{ phase: number; name: string }> {
  if (!Array.isArray(input) || input.length === 0) throw new PlanRuleError('phases must be a non-empty list');
  if (input.length > 10) throw new PlanRuleError('A plan has at most 10 phases');
  return input.map((p, idx) => {
    const name = String((p as { name?: unknown })?.name ?? '').trim();
    if (!name) throw new PlanRuleError(`Phase ${idx + 1} needs a name`);
    if (name.length > 80) throw new PlanRuleError('Phase names are at most 80 characters');
    return { phase: idx + 1, name };
  });
}

/** RCM prices are decimal major units; plans keep integer minor units (2 decimals). */
export function toMinor(amount: number | string): number {
  const n = typeof amount === 'string' ? Number(amount) : amount;
  if (!Number.isFinite(n) || n < 0) throw new PlanRuleError('Price must be a number ≥ 0');
  return Math.round(n * 100);
}
