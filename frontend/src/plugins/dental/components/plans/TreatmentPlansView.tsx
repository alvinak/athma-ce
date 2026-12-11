'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { ToneBadge } from '@/components/ui/tone-badge';
import { useToast } from '@/components/ui/use-toast';
import { cn } from '@/lib/utils';
import { useCreatePlan, usePatientChart, usePlans } from '../../hooks/use-dental';
import { apiError, formatMinor } from '../../lib/format';
import { useHasPermission } from '../../lib/permissions';
import type { TreatmentPlan } from '../../types';
import { PlanEditor } from './PlanEditor';
import { PLAN_STATUS } from './plan-style';

const range = (p: TreatmentPlan) =>
  p.totalMinMinor === p.totalMaxMinor
    ? formatMinor(p.totalMinMinor, p.currency)
    : `${formatMinor(p.totalMinMinor, p.currency)} – ${formatMinor(p.totalMaxMinor, p.currency)}`;

/** The patient's treatment plans: a list on the side and the selected plan beside it. */
export function TreatmentPlansView({ patientId }: { patientId: string }) {
  const canWrite = useHasPermission('dental.plan.write');
  const [showOld, setShowOld] = useState(false);
  const { data: plans, isLoading } = usePlans(patientId, showOld);
  const { data: chart } = usePatientChart(patientId);
  const numbering = chart?.settings.defaultNumbering ?? 'FDI';
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!selected && plans?.length) setSelected(plans[0].id);
  }, [plans, selected]);

  return (
    <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
      <aside className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold">Treatment plans</h3>
          {canWrite && <Button size="sm" onClick={() => setCreating(true)}>New plan</Button>}
        </div>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <Checkbox checked={showOld} onChange={(e) => setShowOld(e.target.checked)} /> Show superseded versions
        </label>
        {isLoading ? <Skeleton className="h-24 w-full" /> : !plans?.length ? (
          <p className="text-sm text-muted-foreground">No treatment plans yet.</p>
        ) : (
          <ul className="space-y-1" aria-label="Treatment plans">
            {plans.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => setSelected(p.id)}
                  aria-current={selected === p.id ? 'true' : undefined}
                  className={cn('w-full rounded-md border px-3 py-2 text-start text-sm hover:bg-muted/50', selected === p.id && 'border-primary bg-muted/60')}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{p.title}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">v{p.version}</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <ToneBadge tone={PLAN_STATUS[p.status].tone}>{PLAN_STATUS[p.status].label}</ToneBadge>
                    <span className="text-xs tabular-nums text-muted-foreground">{p.estimatedAt ? range(p) : 'not estimated'}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>
      <section className="min-w-0">
        {selected ? (
          <PlanEditor patientId={patientId} planId={selected} numbering={numbering} onOpenPlan={setSelected} />
        ) : (
          <p className="text-sm text-muted-foreground">Choose a plan, or start a new one.</p>
        )}
      </section>
      <NewPlanDialog patientId={patientId} open={creating} onClose={() => setCreating(false)} onCreated={setSelected} />
    </div>
  );
}

function NewPlanDialog({ patientId, open, onClose, onCreated }: {
  patientId: string; open: boolean; onClose: () => void; onCreated: (id: string) => void;
}) {
  const { toast } = useToast();
  const create = useCreatePlan(patientId);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [phases, setPhases] = useState('Urgent care\nRestorative\nMaintenance');

  const submit = async () => {
    const names = phases.split('\n').map((s) => s.trim()).filter(Boolean);
    try {
      const plan = await create.mutateAsync({
        title: title.trim(),
        notes: notes.trim() || undefined,
        phases: names.length ? names.map((name) => ({ name })) : undefined,
      });
      setTitle(''); setNotes('');
      onCreated(plan.id);
      onClose();
    } catch (err) {
      toast({ title: 'Could not create the plan', description: apiError(err), variant: 'destructive' });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New treatment plan</DialogTitle>
          <DialogDescription>Add items after the plan is created.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="plan-title">Title</Label>
            <Input id="plan-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Full mouth rehabilitation" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="plan-phases">Phases (one per line)</Label>
            <Textarea id="plan-phases" rows={3} value={phases} onChange={(e) => setPhases(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="plan-notes">Notes</Label>
            <Textarea id="plan-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!title.trim() || create.isPending} onClick={() => void submit()}>Create plan</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
