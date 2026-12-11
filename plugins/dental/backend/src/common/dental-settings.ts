import { Injectable, Logger } from '@nestjs/common';
import { isNumbering, type Numbering } from '../rules/tooth-numbering';

const CACHE_TTL_MS = 60_000;

/**
 * Reads dental config keys (declared in athma-plugin.json `configKeys`) from
 * Foundation's config hierarchy (facility → tenant → instance) through the
 * public `GET /api/v1/configs/resolve` endpoint, as the oncology plugin does.
 * Any failure falls back to the manifest default and is logged once per minute
 * per key; none of these keys is a safety gate.
 */
@Injectable()
export class DentalSettings {
  private readonly logger = new Logger('DentalSettings');
  private readonly cache = new Map<string, { value: unknown; expiresAt: number }>();
  private readonly baseUrl = (process.env.FOUNDATION_BASE_URL || 'http://localhost:3010').replace(/\/+$/, '');

  private async resolve(key: string, tenantId: string, facilityId?: string | null): Promise<unknown> {
    const cacheKey = `${key}:${tenantId}:${facilityId ?? ''}`;
    const hit = this.cache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) return hit.value;
    let value: unknown = undefined;
    try {
      const headers: Record<string, string> = { 'x-tenant-id': tenantId };
      if (facilityId) headers['x-facility-id'] = facilityId;
      const res = await fetch(`${this.baseUrl}/api/v1/configs/resolve?key=${encodeURIComponent(key)}`, {
        headers, signal: AbortSignal.timeout(3000),
      });
      if (res.ok) {
        const body = (await res.json()) as { value?: unknown; data?: { value?: unknown } };
        value = body?.value ?? body?.data?.value;
      } else if (res.status !== 404) {
        this.logger.warn(`Config resolve for ${key} returned ${res.status}; using the default`);
      }
    } catch (err) {
      this.logger.warn(`Config resolve for ${key} failed (${(err as Error).message}); using the default`);
    }
    this.cache.set(cacheKey, { value, expiresAt: Date.now() + CACHE_TTL_MS });
    return value;
  }

  async number(key: string, fallback: number, tenantId: string, facilityId?: string | null): Promise<number> {
    const v = await this.resolve(key, tenantId, facilityId);
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
    return Number.isFinite(n) ? n : fallback;
  }

  async defaultNumbering(tenantId: string, facilityId?: string | null): Promise<Numbering> {
    const v = await this.resolve('dental.chart.default_numbering', tenantId, facilityId);
    const s = typeof v === 'string' ? v.trim().toUpperCase() : '';
    return isNumbering(s) ? s : 'FDI';
  }

  /** Plans whose highest total is above this (minor units) need specialist approval; 0 = never. */
  async approvalThresholdMinor(tenantId: string, facilityId?: string | null): Promise<number> {
    return Math.max(0, Math.trunc(await this.number('dental.plan.require_specialist_approval_over', 0, tenantId, facilityId)));
  }

  /** Below this age a parent or guardian signs consent. */
  async minorAgeYears(tenantId: string, facilityId?: string | null): Promise<number> {
    const n = Math.trunc(await this.number('dental.consent.minor_age_years', 18, tenantId, facilityId));
    return n > 0 && n < 30 ? n : 18;
  }

  /** Post the RCM charge as soon as a procedure is completed. */
  async autoPostOnComplete(tenantId: string, facilityId?: string | null): Promise<boolean> {
    const v = await this.resolve('dental.billing.auto_post_on_complete', tenantId, facilityId);
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') return v.trim().toLowerCase() !== 'false';
    return true;
  }

  pocketAlertMm(tenantId: string, facilityId?: string | null): Promise<number> {
    return this.number('dental.perio.pocket_alert_mm', 5, tenantId, facilityId);
  }

  /** Chair turnover when neither the procedures nor the chair set one. */
  async defaultCleanupMinutes(tenantId: string, facilityId?: string | null): Promise<number> {
    const n = Math.trunc(await this.number('dental.scheduling.default_cleanup_minutes', 10, tenantId, facilityId));
    return n >= 0 && n <= 120 ? n : 10;
  }

  /** An unused emergency hold goes back to normal booking this long before it starts. */
  async holdReleaseMinutes(tenantId: string, facilityId?: string | null): Promise<number> {
    const n = Math.trunc(await this.number('dental.scheduling.emergency_hold_release_minutes', 60, tenantId, facilityId));
    return n >= 0 && n <= 24 * 60 ? n : 60;
  }

  /** Default recall interval (hygiene and exam recalls). */
  async recallIntervalMonths(tenantId: string, facilityId?: string | null): Promise<number> {
    const n = Math.trunc(await this.number('dental.recall.default_interval_months', 6, tenantId, facilityId));
    return n >= 1 && n <= 60 ? n : 6;
  }

  /**
   * The facility timezone (core config `locale.timezone`, the one core
   * scheduling uses for working hours). Falls back to UTC.
   */
  async timezone(tenantId: string, facilityId?: string | null): Promise<string> {
    const v = await this.resolve('locale.timezone', tenantId, facilityId);
    const tz = typeof v === 'string' ? v.trim() : '';
    if (!tz) return 'UTC';
    try {
      new Intl.DateTimeFormat('en', { timeZone: tz });
      return tz;
    } catch {
      return 'UTC';
    }
  }
}
