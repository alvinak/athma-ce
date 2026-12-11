import type { PrismaService } from '@zeal/database-clinical';
import { progressStatus, type ItemStatus, type PlanStatus } from '../rules/treatment-plan';

type Tx = { $queryRawUnsafe: PrismaService['$queryRawUnsafe']; $executeRawUnsafe: PrismaService['$executeRawUnsafe'] };

/**
 * Keeps plan items in step with the procedures ordered from them. Called by the
 * procedures service inside its own transaction when procedures are completed
 * or cancelled: a completed procedure completes its item; a cancelled one puts
 * the item back to accepted so it can be ordered again. The plan's status then
 * follows (in progress, completed) and each change is written to the plan's
 * event trail.
 */
export async function syncPlanItems(tx: Tx, tenantId: string, procedureIds: string[], actorId: string | null): Promise<void> {
  if (procedureIds.length === 0) return;
  const items = await tx.$queryRawUnsafe<Array<{ id: string; plan_id: string; status: string; procedure_status: string }>>(
    `SELECT i.id, i.plan_id, i.status, p.status AS procedure_status
       FROM plugin_dental.treatment_plan_items i
       JOIN plugin_dental.procedures p ON p.id = i.procedure_id AND p.tenant_id = i.tenant_id
      WHERE i.tenant_id = $1::uuid AND i.procedure_id = ANY($2::uuid[]) AND i.status = 'ordered'`,
    tenantId, procedureIds,
  );
  const plans = new Set<string>();
  for (const it of items) {
    const next = it.procedure_status === 'completed' ? 'completed' : it.procedure_status === 'cancelled' ? 'accepted' : null;
    if (!next) continue;
    await tx.$executeRawUnsafe(
      `UPDATE plugin_dental.treatment_plan_items
          SET status = $3, procedure_id = CASE WHEN $3 = 'accepted' THEN NULL ELSE procedure_id END, updated_by = $4::uuid, updated_at = NOW()
        WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      it.id, tenantId, next, actorId,
    );
    await tx.$executeRawUnsafe(
      `INSERT INTO plugin_dental.treatment_plan_events (id, tenant_id, plan_id, item_id, event, from_status, to_status, actor_id, created_at)
       VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4, 'ordered', $5, $6::uuid, clock_timestamp())`,
      tenantId, it.plan_id, it.id, next === 'completed' ? 'item_completed' : 'item_procedure_cancelled', next, actorId,
    );
    plans.add(it.plan_id);
  }
  for (const planId of plans) await refreshPlanStatus(tx, tenantId, planId, actorId);
}

/** Recomputes a plan's status from its items (in progress / completed) and logs a change. */
export async function refreshPlanStatus(tx: Tx, tenantId: string, planId: string, actorId: string | null): Promise<PlanStatus> {
  const [plan] = await tx.$queryRawUnsafe<Array<{ status: PlanStatus }>>(
    'SELECT status FROM plugin_dental.treatment_plans WHERE id = $1::uuid AND tenant_id = $2::uuid FOR UPDATE',
    planId, tenantId,
  );
  if (!plan) return 'draft';
  const items = await tx.$queryRawUnsafe<Array<{ status: ItemStatus }>>(
    'SELECT status FROM plugin_dental.treatment_plan_items WHERE plan_id = $1::uuid AND tenant_id = $2::uuid',
    planId, tenantId,
  );
  const next = progressStatus(plan.status, items);
  if (next !== plan.status) {
    await tx.$executeRawUnsafe(
      `UPDATE plugin_dental.treatment_plans SET status = $3, updated_by = $4::uuid, updated_at = NOW()
        WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      planId, tenantId, next, actorId,
    );
    await tx.$executeRawUnsafe(
      `INSERT INTO plugin_dental.treatment_plan_events (id, tenant_id, plan_id, event, from_status, to_status, actor_id, created_at)
       VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 'status_changed', $3, $4, $5::uuid, clock_timestamp())`,
      tenantId, planId, plan.status, next, actorId,
    );
  }
  return next;
}
