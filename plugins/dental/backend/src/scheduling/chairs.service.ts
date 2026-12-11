import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@zeal/database-clinical';
import { CoreApiClient, type CallerHeaders } from '../common/core-api.client';
import { CoreQueries } from '../common/core-queries';
import { DentalSettings } from '../common/dental-settings';
import { rethrowUnique, rule, tenantId } from '../common/request';
import { SqlParams, toCamel } from '../common/sql';
import { validateChair, validateHours, zonedParts, type WeeklyHours } from '../rules/scheduling';

export interface ChairView {
  /** The Foundation space id: the id bookings, blocks and hours use. */
  chairId: string;
  configId: string;
  facilityId: string;
  name: string;
  code: string | null;
  color: string | null;
  sortOrder: number;
  defaultCleanupMinutes: number | null;
  capabilities: string[];
  active: boolean;
  /** Weekly opening hours in force today. */
  hours: WeeklyHours[];
}

const COLUMNS: Record<string, string> = {
  name: 'name', code: 'code', color: 'color', sortOrder: 'sort_order', defaultCleanupMinutes: 'default_cleanup_minutes',
  capabilities: 'capabilities', active: 'active',
};

/**
 * Dental chairs: a Foundation space of type `dental_chair` plus the plugin's
 * own settings (colour, order, cleanup, capabilities). Opening hours are core
 * space schedules, which core availability and booking already check.
 */
@Injectable()
export class ChairsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreQueries,
    private readonly api: CoreApiClient,
    private readonly settings: DentalSettings,
  ) {}

  async list(facility: string | null, includeInactive = false): Promise<ChairView[]> {
    const sql = new SqlParams().where('tenant_id = {}::uuid', tenantId());
    if (facility) sql.where('facility_id = {}::uuid', facility);
    if (!includeInactive) sql.where('active');
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT * FROM plugin_dental.chair_configs ${sql.whereSql()} ORDER BY sort_order, name`, ...sql.values,
    );
    if (!rows.length) return [];
    const tz = await this.settings.timezone(tenantId(), facility);
    const today = zonedParts(Date.now(), tz).date;
    const hours = await this.core.chairHours(tenantId(), rows.map((r) => r.space_id as string), null, today);
    return rows.map((r) => this.view(r, hours));
  }

  async get(chairId: string): Promise<ChairView> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      'SELECT * FROM plugin_dental.chair_configs WHERE tenant_id = $1::uuid AND space_id = $2::uuid', tenantId(), chairId,
    );
    if (!rows[0]) throw new NotFoundException('Dental chair not found');
    const tz = await this.settings.timezone(tenantId(), rows[0].facility_id as string);
    const hours = await this.core.chairHours(tenantId(), [chairId], null, zonedParts(Date.now(), tz).date);
    return this.view(rows[0], hours);
  }

  /** An active chair in the facility (400 otherwise). */
  async requireActive(chairId: string, facility: string): Promise<ChairView> {
    const chair = await this.get(chairId);
    if (!chair.active) throw new BadRequestException('This chair is not in use');
    if (chair.facilityId !== facility) throw new BadRequestException('This chair is in another facility');
    return chair;
  }

  private view(r: Record<string, unknown>, hours: Awaited<ReturnType<CoreQueries['chairHours']>>): ChairView {
    const c = toCamel<Record<string, unknown>>(r);
    return {
      chairId: c.spaceId as string,
      configId: c.id as string,
      facilityId: c.facilityId as string,
      name: c.name as string,
      code: (c.code as string | null) ?? null,
      color: (c.color as string | null) ?? null,
      sortOrder: Number(c.sortOrder ?? 0),
      defaultCleanupMinutes: c.defaultCleanupMinutes === null || c.defaultCleanupMinutes === undefined ? null : Number(c.defaultCleanupMinutes),
      capabilities: (c.capabilities as string[]) ?? [],
      active: !!c.active,
      hours: hours.filter((h) => h.chairId === c.spaceId && h.isAvailable)
        .map((h) => ({ dayOfWeek: h.dayOfWeek, startTime: h.startTime, endTime: h.endTime })),
    };
  }

  /**
   * Makes a chair: a new Foundation space (or an existing one given as
   * `spaceId`), the plugin settings and, when `hours` is given, its opening hours.
   */
  async create(body: Record<string, unknown>, facility: string, caller: CallerHeaders): Promise<ChairView> {
    const f = rule(() => validateChair(body, false));
    const hours = body.hours === undefined ? null : rule(() => validateHours(body.hours));
    let spaceId: string;
    if (body.spaceId !== undefined && body.spaceId !== null && body.spaceId !== '') {
      spaceId = String(body.spaceId);
      const space = await this.api.foundation<Record<string, unknown>>(caller, 'GET', `/spaces/${encodeURIComponent(spaceId)}`);
      const spaceFacility = space?.facilityId ?? space?.facility_id;
      if (spaceFacility !== facility) throw new BadRequestException('The space is not in this facility');
    } else {
      const space = await this.api.foundation<{ id: string }>(caller, 'POST', '/spaces', {
        facilityId: facility, name: f.name, spaceNumber: f.code ?? undefined, spaceType: 'dental_chair', capacity: 1, isActive: true,
      });
      spaceId = space.id;
    }
    try {
      await this.prisma.$executeRawUnsafe(
        `INSERT INTO plugin_dental.chair_configs (id, tenant_id, facility_id, space_id, name, code, color, sort_order, default_cleanup_minutes,
           capabilities, active, created_at, updated_at)
         VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9::text[], true, NOW(), NOW())`,
        tenantId(), facility, spaceId, f.name, f.code ?? null, f.color ?? null, f.sortOrder ?? 0, f.defaultCleanupMinutes ?? null, f.capabilities ?? [],
      );
    } catch (err) {
      rethrowUnique(err, 'This space is already a dental chair');
    }
    if (hours) await this.setHours(spaceId, facility, hours, caller);
    return this.get(spaceId);
  }

  /** Changes the chair's settings; a new name or code is copied to the Foundation space. */
  async update(chairId: string, body: Record<string, unknown>, caller: CallerHeaders): Promise<ChairView> {
    const chair = await this.get(chairId);
    const f = rule(() => validateChair(body, true));
    const hours = body.hours === undefined ? null : rule(() => validateHours(body.hours));
    const spaceChange: Record<string, unknown> = {};
    if (f.name !== undefined && f.name !== chair.name) spaceChange.name = f.name;
    if (f.code !== undefined && f.code !== chair.code && f.code) spaceChange.spaceNumber = f.code;
    if (f.active !== undefined && f.active !== chair.active) spaceChange.isActive = f.active;
    if (Object.keys(spaceChange).length) await this.api.foundation(caller, 'PUT', `/spaces/${chairId}`, spaceChange);

    const keys = Object.keys(f).filter((k) => k in COLUMNS);
    if (keys.length) {
      const values: unknown[] = [tenantId(), chairId];
      const sets = keys.map((k) => {
        values.push((f as Record<string, unknown>)[k]);
        return `${COLUMNS[k]} = $${values.length}${k === 'capabilities' ? '::text[]' : ''}`;
      });
      await this.prisma.$executeRawUnsafe(
        `UPDATE plugin_dental.chair_configs SET ${sets.join(', ')}, updated_at = NOW() WHERE tenant_id = $1::uuid AND space_id = $2::uuid`,
        ...values,
      );
    }
    if (hours) await this.setHours(chairId, chair.facilityId, hours, caller);
    return this.get(chairId);
  }

  async replaceHours(chairId: string, body: Record<string, unknown>, caller: CallerHeaders): Promise<ChairView> {
    const chair = await this.get(chairId);
    const hours = rule(() => validateHours(body?.hours));
    await this.setHours(chairId, chair.facilityId, hours, caller);
    return this.get(chairId);
  }

  /**
   * Replaces the chair's weekly hours through core space schedules: the old
   * rows are deleted and the new ones start today (facility time). Bookings
   * already made are not moved.
   */
  private async setHours(chairId: string, facility: string, hours: WeeklyHours[], caller: CallerHeaders): Promise<void> {
    const existing = await this.core.chairHours(tenantId(), [chairId], null, null);
    for (const h of existing) await this.api.request(caller, 'DELETE', `/scheduling/space-schedules/${h.id}`);
    const tz = await this.settings.timezone(tenantId(), facility);
    const today = zonedParts(Date.now(), tz).date;
    for (const h of hours) {
      await this.api.request(caller, 'POST', '/scheduling/space-schedules', {
        spaceId: chairId, facilityId: facility, dayOfWeek: h.dayOfWeek, startTime: `${h.startTime}:00`, endTime: `${h.endTime}:00`,
        isAvailable: true, effectiveFrom: today,
      });
    }
  }
}
