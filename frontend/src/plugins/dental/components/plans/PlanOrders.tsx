'use client';

import { Button } from '@/components/ui/button';
import { ToneBadge } from '@/components/ui/tone-badge';
import { useToast } from '@/components/ui/use-toast';
import { useOrderPlanItem, usePlan, usePlans } from '../../hooks/use-dental';
import { apiError, formatMinor } from '../../lib/format';
import { useHasPermission } from '../../lib/permissions';
import type { Numbering } from '../../lib/rules/tooth-numbering';
import type { TreatmentPlan } from '../../types';
import { siteLabel } from '../clinical/ClinicalRecords';
import { URGENCY } from './plan-style';

const ACTIVE = new Set(['accepted', 'partially_accepted', 'in_progress']);

/**
 * Accepted plan items not yet done, for ordering in this encounter. Ordering
 * creates the procedure (and its core clinical order) linked to the item.
 */
export function PlanOrders({ patientId, encounterId, numbering }: { patientId: string; encounterId: string; numbering: Numbering }) {
  const canRead = useHasPermission('dental.plan.read');
  const { data: plans } = usePlans(canRead ? patientId : '');
  const active = (plans ?? []).filter((p) => ACTIVE.has(p.status));
  if (!canRead || active.length === 0) return null;
  return (
    <section className="space-y-2" aria-labelledby="plan-orders">
      <h3 id="plan-orders" className="text-sm font-semibold">From treatment plan</h3>
      {active.map((p) => <PlanItems key={p.id} plan={p} patientId={patientId} encounterId={encounterId} numbering={numbering} />)}
    </section>
  );
}

function PlanItems({ plan, patientId, encounterId, numbering }: { plan: TreatmentPlan; patientId: string; encounterId: string; numbering: Numbering }) {
  const { toast } = useToast();
  const canOrder = useHasPermission('dental.clinical.write');
  const { data } = usePlan(plan.id);
  const order = useOrderPlanItem(patientId);
  const items = (data?.items ?? []).filter((i) => i.status === 'accepted' || i.status === 'ordered');
  if (!data || items.length === 0) return null;

  const run = async (itemId: string, name: string) => {
    try {
      await order.mutateAsync({ itemId, encounterId });
      toast({ title: 'Procedure ordered', description: name });
    } catch (err) {
      toast({ title: 'Could not order', description: apiError(err), variant: 'destructive' });
    }
  };

  return (
    <div className="rounded-md border">
      <p className="border-b px-3 py-1.5 text-xs text-muted-foreground">{plan.title} · v{plan.version}</p>
      <ul className="divide-y">
        {items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-2 px-3 py-1.5 text-sm">
            <span className="font-mono text-xs">{i.code}</span>
            <span className="min-w-0 flex-1">{i.name} <span className="text-xs text-muted-foreground">{siteLabel(i, numbering)}</span></span>
            <ToneBadge tone={URGENCY[i.urgency].tone}>{URGENCY[i.urgency].label}</ToneBadge>
            <span className="text-xs tabular-nums text-muted-foreground">{formatMinor(i.netMinor, data.currency)}</span>
            {i.status === 'ordered' ? (
              <ToneBadge tone="violet">Ordered</ToneBadge>
            ) : canOrder ? (
              <Button size="sm" variant="outline" disabled={order.isPending} onClick={() => void run(i.id, i.name)}>Order</Button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
