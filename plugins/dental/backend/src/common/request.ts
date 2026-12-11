import { BadRequestException, ConflictException, Injectable, PipeTransform } from '@nestjs/common';
import { RequestContext } from '@zeal/shared-utils';
import { isUuid } from './sql';
import { ToothNumberError } from '../rules/tooth-numbering';
import { SurfaceError } from '../rules/surfaces';
import { AlertRuleError } from '../rules/medical-alerts';
import { CatalogRuleError } from '../rules/catalog';
import { ChartRuleError } from '../rules/tooth-state';
import { PerioRuleError } from '../rules/perio';
import { ProcedureRuleError } from '../rules/procedures';
import { DiagnosisRuleError } from '../rules/diagnoses';
import { ImageRuleError } from '../rules/images';
import { PlanRuleError } from '../rules/treatment-plan';
import { ConsentRuleError } from '../rules/consent';
import { BillingRuleError } from '../rules/billing';
import { RxRuleError } from '../rules/rx-safety';
import { LabRuleError } from '../rules/lab';
import { SchedulingRuleError } from '../rules/scheduling';
import { RecallRuleError } from '../rules/recall';

export function tenantId(): string {
  const id = RequestContext.getStore()?.tenantId;
  if (!id) throw new Error('Tenant context not available');
  return id;
}

/** Facility from the x-facility-id header, when the request carried one. */
export function facilityId(req: { headers?: Record<string, unknown> }): string | null {
  const v = req?.headers?.['x-facility-id'];
  return isUuid(v) ? v : null;
}

/** Current user id, or null when the token subject is not a UUID (service tokens). */
export function userId(): string | null {
  const id = RequestContext.getUserId();
  return isUuid(id) ? id : null;
}

export function requireUuid(value: unknown, name: string): string {
  if (!isUuid(value)) throw new BadRequestException(`${name} must be a UUID`);
  return value;
}

const RULE_ERRORS = [
  ToothNumberError, SurfaceError, AlertRuleError, CatalogRuleError, ChartRuleError, PerioRuleError,
  ProcedureRuleError, DiagnosisRuleError, ImageRuleError, PlanRuleError, ConsentRuleError,
  BillingRuleError, RxRuleError, LabRuleError, SchedulingRuleError, RecallRuleError,
];

/** Runs a pure rule, turning rule errors into 400 responses. */
export function rule<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    if (RULE_ERRORS.some((E) => err instanceof E)) throw new BadRequestException((err as Error).message);
    throw err;
  }
}

/** Maps a Postgres unique violation (23505) to 409; rethrows anything else. */
export function rethrowUnique(err: unknown, message: string): never {
  const e = err as { code?: string; meta?: { code?: string }; message?: string };
  if (e?.code === '23505' || e?.meta?.code === '23505' || /23505|unique constraint/i.test(e?.message ?? '')) {
    throw new ConflictException(message);
  }
  throw err;
}

/** Route-param pipe: any UUID-shaped id (seeded demo ids are not RFC-versioned). */
@Injectable()
export class UuidParam implements PipeTransform<string, string> {
  transform(value: string): string {
    return requireUuid(value, 'id');
  }
}

/** Whether the caller's token carries a permission (PermissionsGuard puts them on req.user). */
export function hasPermission(req: { user?: { permissions?: unknown } }, permission: string): boolean {
  const perms = req?.user?.permissions;
  return Array.isArray(perms) && perms.includes(permission);
}
