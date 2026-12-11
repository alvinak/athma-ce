'use client';

import { useMemo, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { useCancelProcedure, useDiagnosisAction, useDiagnoses, useProcedures } from '../../hooks/use-dental';
import { apiError } from '../../lib/format';
import { useHasPermission } from '../../lib/permissions';
import type { Numbering } from '../../lib/rules/tooth-numbering';
import type { DentalDiagnosis, DentalProcedure } from '../../types';
import { teethText } from './ClinicalEntryForms';
import { CompleteProceduresDialog } from './CompleteProceduresDialog';
import { ProcedureCharge } from '../billing/ChargeStatus';

const STATUS_VARIANT: Record<string, 'default' | 'secondary' | 'outline' | 'destructive'> = {
  ordered: 'secondary', completed: 'default', cancelled: 'outline', active: 'secondary', resolved: 'outline',
};

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** Where a procedure or plan item is done, as display text. */
export const siteLabel = (p: Pick<DentalProcedure, 'teeth' | 'surfaces' | 'quadrant' | 'arch'>, numbering: Numbering) =>
  p.teeth.length ? `${teethText(p.teeth, numbering)}${p.surfaces ? ` ${p.surfaces}` : ''}`
    : p.quadrant ? `Quadrant ${p.quadrant}` : p.arch ? `${p.arch === 'upper' ? 'Upper' : 'Lower'} arch` : 'Whole mouth';

/** A reason prompt for "entered in error", "cancel", "reject" and "revoke". */
export function ReasonDialog({ title, open, onClose, onConfirm, busy }: {
  title: string; open: boolean; onClose: () => void; onConfirm: (reason: string) => void; busy: boolean;
}) {
  const [reason, setReason] = useState('');
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { setReason(''); onClose(); } }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <Textarea autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (required)" aria-label="Reason" />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Back</Button>
          <Button disabled={!reason.trim() || busy} onClick={() => { onConfirm(reason.trim()); setReason(''); }}>Confirm</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Diagnoses and procedures of one encounter (or every encounter when
 * `encounterId` is not given). Ordered procedures can be ticked and completed
 * together, which is how bridge parts are completed.
 */
export function ClinicalRecords({ patientId, encounterId, numbering, tooth }: {
  patientId: string; encounterId?: string; numbering: Numbering; tooth?: number;
}) {
  const { toast } = useToast();
  const canWrite = useHasPermission('dental.clinical.write');
  const canComplete = useHasPermission('dental.procedure.complete');
  const canBilling = useHasPermission('dental.billing.read');
  const params = { encounterId, tooth };
  const { data: diagnoses, isLoading: dxLoading } = useDiagnoses(patientId, params);
  const { data: procedures, isLoading: prLoading } = useProcedures(patientId, params);
  const dxAction = useDiagnosisAction(patientId);
  const cancel = useCancelProcedure(patientId);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [completing, setCompleting] = useState<DentalProcedure[] | null>(null);
  const [reasonFor, setReasonFor] = useState<{ kind: 'dx'; item: DentalDiagnosis } | { kind: 'proc'; item: DentalProcedure } | null>(null);

  const dxById = useMemo(() => new Map((diagnoses ?? []).map((d) => [d.id, d])), [diagnoses]);
  const ordered = (procedures ?? []).filter((p) => p.status === 'ordered');
  const pickedList = ordered.filter((p) => picked.has(p.id));

  const run = async (fn: () => Promise<unknown>, done: string) => {
    try {
      await fn();
      toast({ title: done });
    } catch (err) {
      toast({ title: 'Action failed', description: apiError(err), variant: 'destructive' });
    }
  };

  if (dxLoading || prLoading) return <Skeleton className="h-32 w-full" />;

  return (
    <div className="space-y-5">
      <section aria-labelledby="dx-heading">
        <h4 id="dx-heading" className="mb-2 text-sm font-semibold">Diagnoses</h4>
        {!diagnoses?.length ? <p className="text-sm text-muted-foreground">None recorded.</p> : (
          <ul className="divide-y rounded-md border">
            {diagnoses.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <span className="font-mono text-xs">{d.icdCode}</span>
                <span className="font-medium">{d.label}</span>
                <span className="text-xs text-muted-foreground">{d.teeth.length ? `Teeth ${teethText(d.teeth, numbering)}` : 'Whole mouth'}</span>
                {d.diagnosisType !== 'primary' && <Badge variant="outline">{d.diagnosisType}</Badge>}
                <Badge variant={STATUS_VARIANT[d.status] ?? 'outline'}>{d.status}</Badge>
                {!encounterId && <span className="text-xs text-muted-foreground">{when(d.createdAt)}</span>}
                {canWrite && (
                  <span className="ms-auto flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => void run(() => dxAction.mutateAsync({ id: d.id, action: d.status === 'active' ? 'resolve' : 'reactivate' }),
                      d.status === 'active' ? 'Diagnosis resolved' : 'Diagnosis active again')}>
                      {d.status === 'active' ? 'Resolve' : 'Reactivate'}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setReasonFor({ kind: 'dx', item: d })}>Error</Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="proc-heading">
        <div className="mb-2 flex items-center justify-between">
          <h4 id="proc-heading" className="text-sm font-semibold">Procedures</h4>
          {canComplete && pickedList.length > 0 && (
            <Button size="sm" onClick={() => setCompleting(pickedList)}>
              <CheckCircle2 className="me-1 h-4 w-4" />Complete {pickedList.length} selected
            </Button>
          )}
        </div>
        {!procedures?.length ? <p className="text-sm text-muted-foreground">None recorded.</p> : (
          <ul className="divide-y rounded-md border">
            {procedures.map((p) => {
              const dx = p.diagnosisId ? dxById.get(p.diagnosisId) : null;
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                  {canComplete && p.status === 'ordered' && (
                    <Checkbox
                      checked={picked.has(p.id)}
                      aria-label={`Select ${p.code} for completion`}
                      onChange={(e) => { const on = e.target.checked; setPicked((s) => { const n = new Set(s); if (on) n.add(p.id); else n.delete(p.id); return n; }); }}
                    />
                  )}
                  <span className="font-mono text-xs">{p.code}</span>
                  <span className="font-medium">{p.name}</span>
                  <span className="text-xs text-muted-foreground">{siteLabel(p, numbering)}</span>
                  {dx && <span className="text-xs text-muted-foreground">for {dx.icdCode}</span>}
                  <Badge variant={STATUS_VARIANT[p.status] ?? 'outline'}>{p.status}</Badge>
                  {p.completedAt && <span className="text-xs text-muted-foreground">{when(p.completedAt)}</span>}
                  {canBilling && <ProcedureCharge patientId={patientId} procedure={p} />}
                  {!encounterId && !p.completedAt && <span className="text-xs text-muted-foreground">{when(p.createdAt)}</span>}
                  {p.status === 'ordered' && (
                    <span className="ms-auto flex gap-1">
                      {canComplete && <Button size="sm" variant="outline" onClick={() => setCompleting([p])}>Complete</Button>}
                      {canWrite && <Button size="sm" variant="ghost" onClick={() => setReasonFor({ kind: 'proc', item: p })}>Cancel</Button>}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <CompleteProceduresDialog
        patientId={patientId}
        procedures={completing ?? []}
        numbering={numbering}
        open={!!completing}
        onOpenChange={(o) => { if (!o) { setCompleting(null); setPicked(new Set()); } }}
      />
      <ReasonDialog
        title={reasonFor?.kind === 'dx' ? `Mark ${reasonFor.item.icdCode} as entered in error?` : `Cancel ${reasonFor?.item.code ?? ''}?`}
        open={!!reasonFor}
        busy={dxAction.isPending || cancel.isPending}
        onClose={() => setReasonFor(null)}
        onConfirm={(reason) => {
          const r = reasonFor;
          setReasonFor(null);
          if (!r) return;
          if (r.kind === 'dx') void run(() => dxAction.mutateAsync({ id: r.item.id, action: 'error', reason }), 'Diagnosis marked as entered in error');
          else void run(() => cancel.mutateAsync({ id: r.item.id, reason }), 'Procedure cancelled');
        }}
      />
    </div>
  );
}
