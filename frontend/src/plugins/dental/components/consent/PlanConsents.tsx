'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ToneBadge } from '@/components/ui/tone-badge';
import { useConsentTemplates } from '../../hooks/use-dental';
import { useHasPermission } from '../../lib/permissions';
import type { TreatmentPlanDetail } from '../../types';
import { ConsentCaptureDialog } from './ConsentCaptureDialog';

const CLOSED = new Set(['superseded', 'cancelled', 'declined']);

/** The consents a plan's procedures need, whether each is signed, and a way to sign it. */
export function PlanConsents({ patientId, plan }: { patientId: string; plan: TreatmentPlanDetail }) {
  const canRead = useHasPermission('dental.consent.read');
  const canCapture = useHasPermission('dental.consent.capture');
  const { data } = useConsentTemplates(plan.id, 'en', canRead && plan.items.length > 0);
  const [capturing, setCapturing] = useState<string | null>(null);
  if (!canRead || !data || (data.templates.length === 0 && data.missingTemplates.length === 0)) return null;
  const open = !CLOSED.has(plan.status);
  return (
    <section className="space-y-2" aria-labelledby="plan-consents">
      <h3 id="plan-consents" className="text-sm font-semibold">Consents needed</h3>
      <ul className="divide-y rounded-md border">
        {data.templates.map((t) => (
          <li key={t.templateCode} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
            <span className="min-w-0 flex-1">
              <span className="font-medium">{t.title}</span>
              <span className="ms-2 font-mono text-xs text-muted-foreground">{(t.planProcedureCodes ?? []).join(', ')}</span>
            </span>
            {t.requiresWitness && <span className="text-xs text-muted-foreground">witness needed</span>}
            {t.capturedForPlan
              ? <ToneBadge tone="green">Signed</ToneBadge>
              : <ToneBadge tone="amber">Not signed</ToneBadge>}
            {canCapture && open && (
              <Button size="sm" variant={t.capturedForPlan ? 'ghost' : 'outline'} onClick={() => setCapturing(t.templateCode)}>
                {t.capturedForPlan ? 'Sign again' : 'Capture'}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {data.missingTemplates.length > 0 && (
        <p className="text-xs text-amber-700 dark:text-amber-400">No consent template found for: {data.missingTemplates.join(', ')}</p>
      )}
      <ConsentCaptureDialog
        patientId={patientId}
        planId={plan.id}
        templateCode={capturing ?? undefined}
        open={capturing !== null}
        onClose={() => setCapturing(null)}
      />
    </section>
  );
}
