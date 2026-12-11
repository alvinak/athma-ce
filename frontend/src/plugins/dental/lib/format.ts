/** Minor units → display amount, e.g. 120000 INR → "₹1,200.00". */
export function formatMinor(minor: number | null | undefined, currency: string | null | undefined): string {
  if (minor === null || minor === undefined) return '—';
  const code = currency || 'INR';
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: code }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${code}`;
  }
}

/** The message from an API error (Nest puts validation messages in an array). */
export function apiError(err: unknown): string {
  const e = err as { response?: { data?: { message?: string | string[] } }; message?: string };
  const m = e?.response?.data?.message ?? e?.message ?? 'Something went wrong';
  return Array.isArray(m) ? m.join(', ') : m;
}

export const humanize = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/** Language names in their own script, for consent and prescription language pickers. */
export const LANGUAGE_NAMES: Record<string, string> = { en: 'English', ar: 'العربية', hi: 'हिन्दी', ml: 'മലയാളം' };
