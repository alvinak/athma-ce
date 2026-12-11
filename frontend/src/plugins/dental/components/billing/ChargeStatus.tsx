'use client';

import { RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ToneBadge, type BadgeTone } from '@/components/ui/tone-badge';
import { useToast } from '@/components/ui/use-toast';
import { usePostProcedureCharge } from '../../hooks/use-dental';
import { apiError, formatMinor } from '../../lib/format';
import { useHasPermission } from '../../lib/permissions';

export const CHARGE_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  not_posted: { label: 'Not charged', tone: 'slate' },
  posting: { label: 'Charging…', tone: 'sky' },
  posted: { label: 'Charged', tone: 'green' },
  failed: { label: 'Charge failed', tone: 'red' },
};

/**
 * The billing state of a completed procedure, with a button to post (or retry)
 * the RCM charge for users with `dental.billing.post`. The failure reason is
 * in the badge's tooltip.
 */
export function ProcedureCharge({ patientId, procedure }: {
  patientId: string;
  procedure: { id: string; status: string; chargeStatus: string; chargeError?: string | null; chargeAmountMinor?: number | null; chargeCurrency?: string | null; code: string };
}) {
  const { toast } = useToast();
  const canPost = useHasPermission('dental.billing.post');
  const post = usePostProcedureCharge(patientId);
  if (procedure.status !== 'completed') return null;
  const s = CHARGE_STATUS[procedure.chargeStatus] ?? CHARGE_STATUS.not_posted;
  const retry = procedure.chargeStatus === 'not_posted' || procedure.chargeStatus === 'failed';
  return (
    <span className="inline-flex items-center gap-1">
      <ToneBadge tone={s.tone} title={procedure.chargeError ?? undefined}>
        {s.label}
        {procedure.chargeStatus === 'posted' && procedure.chargeAmountMinor != null && ` · ${formatMinor(procedure.chargeAmountMinor, procedure.chargeCurrency)}`}
      </ToneBadge>
      {canPost && retry && (
        <Button size="sm" variant="ghost" disabled={post.isPending} aria-label={`${procedure.chargeStatus === 'failed' ? 'Retry' : 'Post'} charge for ${procedure.code}`}
          onClick={() => post.mutate(procedure.id, {
            onSuccess: () => toast({ title: 'Charge posted' }),
            onError: (err) => toast({ title: 'Charge not posted', description: apiError(err), variant: 'destructive' }),
          })}>
          <RotateCw className="me-1 h-3.5 w-3.5" aria-hidden />{procedure.chargeStatus === 'failed' ? 'Retry' : 'Post'}
        </Button>
      )}
    </span>
  );
}
