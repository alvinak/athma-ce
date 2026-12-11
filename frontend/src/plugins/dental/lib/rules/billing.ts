/**
 * Dental billing rules: when a procedure or lab case can be charged, how much,
 * and the charge note RCM shows. Amounts are integer minor units here and
 * decimal major units on the RCM side. Pure: no I/O.
 */
import { itemQuantity } from './treatment-plan';

export class BillingRuleError extends Error {}

/** not_posted → posting → posted, or failed (retry allowed). */
export const CHARGE_STATUSES = ['not_posted', 'posting', 'posted', 'failed'] as const;
export type ChargeStatus = (typeof CHARGE_STATUSES)[number];

/** Statuses from which a post (or retry) may start. `posting` is included so a
 *  post interrupted half-way can be retried; the RCM lookup makes it safe. */
const POSTABLE = new Set(['not_posted', 'failed', 'posting']);

export function assertCanPost(recordStatus: string, chargeStatus: string, what: 'procedure' | 'lab case'): void {
  if (what === 'procedure' && recordStatus !== 'completed') {
    throw new BillingRuleError('Only completed procedures are charged');
  }
  if (what === 'lab case' && !['received', 'tried_in', 'fitted'].includes(recordStatus)) {
    throw new BillingRuleError('The lab fee is charged once the work is received');
  }
  if (chargeStatus === 'posted') throw new BillingRuleError(`This ${what} is already charged`);
  if (!POSTABLE.has(chargeStatus)) throw new BillingRuleError(`Charge status ${chargeStatus} cannot be posted`);
}

export type PriceSource = 'plan' | 'fee_schedule' | 'list_price';

export interface ChargeLine {
  quantity: number;
  unitPriceMinor: number;
  grossMinor: number;
  discountMinor: number;
  source: PriceSource;
}

/**
 * The amount to charge for a completed procedure. A plan item's agreed price
 * (and discount) wins; then the fee schedule price; then the catalogue list
 * price. Multi-tooth procedures are charged per tooth.
 */
export function procedureCharge(input: {
  toothScope: string;
  teeth: number[];
  plan?: { unitPriceMinor: number | null; discountMinor: number } | null;
  scheduleMinor?: number | null;
  listMinor?: number | null;
}): ChargeLine {
  const quantity = itemQuantity(input.toothScope, input.teeth);
  let unit: number | null = null;
  let discount = 0;
  let source: PriceSource = 'list_price';
  if (input.plan && input.plan.unitPriceMinor !== null) {
    unit = input.plan.unitPriceMinor;
    discount = input.plan.discountMinor;
    source = 'plan';
  } else if (input.scheduleMinor !== null && input.scheduleMinor !== undefined) {
    unit = input.scheduleMinor;
    source = 'fee_schedule';
  } else if (input.listMinor !== null && input.listMinor !== undefined) {
    unit = input.listMinor;
  }
  if (unit === null) throw new BillingRuleError('No price: set a list price on the catalogue entry or a fee schedule price');
  if (!Number.isInteger(unit) || unit < 0) throw new BillingRuleError('Price must be a whole number of minor units ≥ 0');
  const gross = unit * quantity;
  discount = Math.min(Math.max(0, discount), gross);
  return { quantity, unitPriceMinor: unit, grossMinor: gross - discount, discountMinor: discount, source };
}

/**
 * The RCM charge body amounts. RCM has no discount field and expects
 * grossAmount = quantity × unitPrice, so a discounted line is sent as one unit
 * at the net amount (the note says so).
 */
export function rcmAmounts(line: ChargeLine): { quantity: number; unitPrice: number; grossAmount: number } {
  if (line.discountMinor > 0) {
    return { quantity: 1, unitPrice: line.grossMinor / 100, grossAmount: line.grossMinor / 100 };
  }
  return { quantity: line.quantity, unitPrice: line.unitPriceMinor / 100, grossAmount: line.grossMinor / 100 };
}

/** A readable site, e.g. "tooth 36 MO", "teeth 11, 21", "quadrant 3", "upper arch". */
export function siteText(site: { teeth: number[]; surfaces?: string | null; quadrant?: number | null; arch?: string | null }): string {
  if (site.teeth.length === 1) return `tooth ${site.teeth[0]}${site.surfaces ? ` ${site.surfaces}` : ''}`;
  if (site.teeth.length > 1) return `teeth ${[...site.teeth].sort((a, b) => a - b).join(', ')}`;
  if (site.quadrant) return `quadrant ${site.quadrant}`;
  if (site.arch) return `${site.arch} arch`;
  return 'whole mouth';
}

/** The charge note: code, name, site (FDI) and how the price was set. Max 500 characters. */
export function chargeNote(input: {
  code: string; name: string; teeth: number[]; surfaces?: string | null; quadrant?: number | null; arch?: string | null;
  line: ChargeLine; currency: string; ref?: string;
}): string {
  const parts = [`${input.code} ${input.name}`, siteText(input)];
  const { line } = input;
  if (line.discountMinor > 0) {
    parts.push(`${line.quantity} × ${(line.unitPriceMinor / 100).toFixed(2)} less discount ${(line.discountMinor / 100).toFixed(2)} ${input.currency}`);
  }
  parts.push(line.source === 'plan' ? 'price from treatment plan' : line.source === 'fee_schedule' ? 'fee schedule price' : 'list price');
  if (input.ref) parts.push(input.ref);
  return `Dental: ${parts.join(' · ')}`.slice(0, 500);
}

/** RCM decimal major units (number or string) → integer minor units, or null. */
export function majorToMinor(amount: unknown): number | null {
  if (amount === null || amount === undefined || amount === '') return null;
  const n = typeof amount === 'number' ? amount : Number(amount);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}
