/**
 * Small helpers for positional-parameter SQL with $queryRawUnsafe.
 * UUID parameters must be cast with ::uuid (see PLUGIN-DEVELOPMENT.md).
 * No Nest imports, so it can be unit-tested.
 */

/** Collects WHERE conditions and their bind values; placeholders are numbered in order. */
export class SqlParams {
  readonly values: unknown[] = [];
  private readonly conditions: string[] = [];

  /** Adds a value and returns its placeholder, e.g. `$3`. */
  bind(value: unknown): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }

  /** Adds a condition; `{}` in the fragment is replaced with the value's placeholder. */
  where(fragment: string, value?: unknown): this {
    this.conditions.push(value === undefined ? fragment : fragment.replace('{}', this.bind(value)));
    return this;
  }

  whereSql(): string {
    return this.conditions.length ? `WHERE ${this.conditions.join(' AND ')}` : '';
  }
}

const camel = (k: string) => k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

/** snake_case row from raw SQL → camelCase object; bigint counts become numbers. */
export function toCamel<T = Record<string, unknown>>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[camel(k)] = typeof v === 'bigint' ? Number(v) : v;
  return out as T;
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_RE.test(v);
}
