'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  Calculator, Check, ChevronDown, ChevronRight, CopyPlus, Pencil, Presentation, Printer, Send, ShieldCheck, Trash2, X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { ToneBadge } from '@/components/ui/tone-badge';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useToast } from '@/components/ui/use-toast';
import { useDiagnoses, usePlan, usePlanAction, usePlanDecisions, usePlanItemMutations } from '../../hooks/use-dental';
import { apiError, formatMinor, humanize } from '../../lib/format';
import { useHasPermission } from '../../lib/permissions';
import type { Numbering } from '../../lib/rules/tooth-numbering';
import type { PlanDecision, PlanUrgency, TreatmentPlanDetail, TreatmentPlanItem } from '../../types';
import { ProcedurePicker } from '../clinical/ClinicalEntryForms';
import { ReasonDialog, siteLabel } from '../clinical/ClinicalRecords';
import { PlanConsents } from '../consent/PlanConsents';
import { ToothPicker } from '../odontogram/ToothPicker';
import { ITEM_STATUS, PLAN_STATUS, PRICE_SOURCE, URGENCY, minorToText, parseMoney } from './plan-style';

const DECIDABLE = new Set(['presented', 'accepted', 'partially_accepted', 'declined']);

/**
 * One treatment plan version: items by phase with prices, the estimate, and
 * the actions its status and the user's permissions allow (estimate, submit,
 * approve or reject, present, record the patient's decisions, revise, cancel).
 */
export function PlanEditor({ patientId, planId, numbering, onOpenPlan }: {
  patientId: string;
  planId: string;
  numbering: Numbering;
  onOpenPlan: (id: string) => void;
}) {
  const { locale } = useParams() as { locale: string };
  const { toast } = useToast();
  const { data: plan, isLoading, error } = usePlan(planId);
  const canWrite = useHasPermission('dental.plan.write');
  const canApprove = useHasPermission('dental.plan.approve');
  const canPresent = useHasPermission('dental.plan.present');
  const action = usePlanAction(patientId, planId);
  const [reasonFor, setReasonFor] = useState<null | 'reject' | 'revise' | 'cancel'>(null);
  const [deciding, setDeciding] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);

  if (isLoading) return <Skeleton className="h-64 w-full" />;
  if (error || !plan) return <p className="text-sm text-destructive">Could not load the plan: {apiError(error)}</p>;

  const run = async (a: 'estimate' | 'submit' | 'approve' | 'reject' | 'present' | 'revise' | 'cancel', reason?: string) => {
    try {
      const res = await action.mutateAsync({ action: a, reason });
      if (a === 'estimate') setWarnings(res.warnings ?? []);
      const done: Record<typeof a, string> = {
        estimate: 'Estimate updated', submit: res.status === 'pending_approval' ? 'Sent for specialist approval' : 'Plan approved',
        approve: 'Plan approved', reject: 'Plan sent back to draft', present: 'Plan marked as presented',
        revise: `Version ${res.version} created`, cancel: 'Plan cancelled',
      };
      toast({ title: done[a] });
      setReasonFor(null);
      if (res.id !== planId) onOpenPlan(res.id);
    } catch (err) {
      toast({ title: 'Could not update the plan', description: apiError(err), variant: 'destructive' });
    }
  };

  const status = PLAN_STATUS[plan.status];
  const draft = plan.status === 'draft';
  const open = !['completed', 'superseded', 'cancelled'].includes(plan.status);
  const hasOrdered = plan.items.some((i) => i.status === 'ordered');
  const t = plan.totals;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold">{plan.title}</h3>
            <span className="text-xs text-muted-foreground">v{plan.version}</span>
            <ToneBadge tone={status.tone}>{status.label}</ToneBadge>
            {plan.approvalRequired && plan.status !== 'pending_approval' && plan.approvedAt && (
              <span className="flex items-center gap-1 text-xs text-muted-foreground"><ShieldCheck className="h-3.5 w-3.5" />Specialist approved</span>
            )}
          </div>
          {plan.notes && <p className="text-sm text-muted-foreground">{plan.notes}</p>}
          {plan.statusReason && <p className="text-sm text-amber-700 dark:text-amber-400">Note: {plan.statusReason}</p>}
          {plan.versions.length > 1 && (
            <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              Versions:
              {plan.versions.map((v) => (
                <Button key={v.id} variant={v.id === plan.id ? 'secondary' : 'ghost'} size="sm" className="h-6 px-2 text-xs"
                  onClick={() => onOpenPlan(v.id)}>v{v.version} · {PLAN_STATUS[v.status].label}</Button>
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {canWrite && draft && (
            <>
              <Button size="sm" variant="outline" onClick={() => void run('estimate')} disabled={action.isPending}>
                <Calculator className="me-1 h-4 w-4" />Estimate
              </Button>
              <Button size="sm" onClick={() => void run('submit')} disabled={action.isPending || plan.estimateStale || plan.items.length === 0}
                title={plan.estimateStale ? 'Run the estimate first' : undefined}>
                <Send className="me-1 h-4 w-4" />Submit
              </Button>
            </>
          )}
          {canApprove && plan.status === 'pending_approval' && (
            <>
              <Button size="sm" onClick={() => void run('approve')} disabled={action.isPending}><Check className="me-1 h-4 w-4" />Approve</Button>
              <Button size="sm" variant="outline" onClick={() => setReasonFor('reject')}><X className="me-1 h-4 w-4" />Send back</Button>
            </>
          )}
          {canPresent && plan.status === 'approved' && (
            <Button size="sm" onClick={() => void run('present')} disabled={action.isPending}><Presentation className="me-1 h-4 w-4" />Mark presented</Button>
          )}
          {canPresent && DECIDABLE.has(plan.status) && !hasOrdered && !plan.items.some((i) => i.status === 'completed') && !deciding && (
            <Button size="sm" onClick={() => setDeciding(true)}>Record decisions</Button>
          )}
          <Button size="sm" variant="outline" asChild>
            <Link href={`/${locale}/dental/patients/${patientId}/plans/${plan.id}/print?numbering=${numbering}`} target="_blank">
              <Printer className="me-1 h-4 w-4" />Print
            </Link>
          </Button>
          {canWrite && open && plan.status !== 'draft' && (
            <Button size="sm" variant="outline" onClick={() => setReasonFor('revise')} disabled={hasOrdered}
              title={hasOrdered ? 'Complete or cancel the ordered procedures first' : undefined}>
              <CopyPlus className="me-1 h-4 w-4" />Revise
            </Button>
          )}
          {canWrite && open && (
            <Button size="sm" variant="ghost" onClick={() => setReasonFor('cancel')} disabled={hasOrdered}>Cancel plan</Button>
          )}
        </div>
      </div>

      <Totals plan={plan} />
      {plan.estimateStale && draft && plan.items.length > 0 && (
        <p className="text-sm text-amber-700 dark:text-amber-400" role="status">Items changed since the last estimate: run Estimate before submitting.</p>
      )}
      {warnings.length > 0 && (
        <ul className="list-disc space-y-0.5 ps-5 text-sm text-amber-700 dark:text-amber-400">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
      )}

      {deciding ? (
        <DecisionForm plan={plan} patientId={patientId} numbering={numbering} onDone={() => setDeciding(false)} />
      ) : (
        <ItemsByPhase plan={plan} patientId={patientId} numbering={numbering} editable={canWrite && draft} />
      )}

      {canWrite && draft && <AddItem plan={plan} patientId={patientId} numbering={numbering} />}

      {t.unpricedItems > 0 && <p className="text-sm text-destructive">{t.unpricedItems} item(s) have no price.</p>}

      <PlanConsents patientId={patientId} plan={plan} />

      <Events plan={plan} />

      <ReasonDialog
        title={reasonFor === 'reject' ? 'Send the plan back to draft' : reasonFor === 'revise' ? 'Revise the plan (new version)' : 'Cancel the plan'}
        open={reasonFor !== null}
        onClose={() => setReasonFor(null)}
        busy={action.isPending}
        onConfirm={(reason) => { if (reasonFor) void run(reasonFor, reason); }}
      />
    </div>
  );
}

function Totals({ plan }: { plan: TreatmentPlanDetail }) {
  const t = plan.totals;
  const money = (m: number) => formatMinor(m, plan.currency);
  const range = t.totalMinMinor === t.totalMaxMinor ? money(t.totalMinMinor) : `${money(t.totalMinMinor)} – ${money(t.totalMaxMinor)}`;
  return (
    <dl className="grid grid-cols-2 gap-3 rounded-md border p-3 text-sm sm:grid-cols-4">
      <div><dt className="text-xs text-muted-foreground">Estimate</dt><dd className="font-semibold tabular-nums">{range}</dd>
        {t.totalMinMinor !== t.totalMaxMinor && <dd className="text-xs text-muted-foreground">depends on the options chosen</dd>}</div>
      <div><dt className="text-xs text-muted-foreground">Accepted</dt><dd className="font-semibold tabular-nums">{money(t.acceptedMinor)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Completed</dt><dd className="font-semibold tabular-nums">{money(t.completedMinor)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Estimated</dt><dd className="tabular-nums">{plan.estimatedAt ? new Date(plan.estimatedAt).toLocaleString() : '—'}</dd></div>
    </dl>
  );
}

function ItemsByPhase({ plan, patientId, numbering, editable }: {
  plan: TreatmentPlanDetail; patientId: string; numbering: Numbering; editable: boolean;
}) {
  const { toast } = useToast();
  const items = usePlanItemMutations(patientId, plan.id);
  const [editing, setEditing] = useState<TreatmentPlanItem | null>(null);
  if (plan.items.length === 0) return <p className="text-sm text-muted-foreground">No items yet.</p>;
  const remove = async (i: TreatmentPlanItem) => {
    try {
      await items.remove.mutateAsync(i.id);
    } catch (err) {
      toast({ title: 'Could not remove the item', description: apiError(err), variant: 'destructive' });
    }
  };
  return (
    <div className="space-y-4">
      {plan.phases.map((ph) => {
        const rows = plan.items.filter((i) => i.phase === ph.phase);
        const total = plan.totals.phases.find((p) => p.phase === ph.phase);
        return (
          <section key={ph.phase} aria-labelledby={`phase-${plan.id}-${ph.phase}`}>
            <div className="mb-1 flex items-baseline justify-between">
              <h4 id={`phase-${plan.id}-${ph.phase}`} className="text-sm font-semibold">Phase {ph.phase} · {ph.name}</h4>
              {total && (
                <span className="text-xs tabular-nums text-muted-foreground">
                  {total.totalMinMinor === total.totalMaxMinor ? formatMinor(total.totalMinMinor, plan.currency)
                    : `${formatMinor(total.totalMinMinor, plan.currency)} – ${formatMinor(total.totalMaxMinor, plan.currency)}`}
                </span>
              )}
            </div>
            {rows.length === 0 ? <p className="text-xs text-muted-foreground">No items in this phase.</p> : (
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40 text-xs text-muted-foreground">
                    <tr>
                      <th className="px-2 py-1.5 text-start font-medium">Treatment</th>
                      <th className="px-2 py-1.5 text-start font-medium">Site</th>
                      <th className="px-2 py-1.5 text-start font-medium">Urgency</th>
                      <th className="px-2 py-1.5 text-end font-medium">Price</th>
                      <th className="px-2 py-1.5 text-end font-medium">Net</th>
                      <th className="px-2 py-1.5 text-start font-medium">Status</th>
                      {editable && <th className="px-2 py-1.5"><span className="sr-only">Actions</span></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((i) => (
                      <tr key={i.id} className="border-t align-top">
                        <td className="px-2 py-1.5">
                          <span className="font-mono text-xs">{i.code}</span> {i.name}
                          {i.alternativeGroup && <div><ToneBadge tone="violet" className="mt-0.5">Option of “{i.alternativeGroup}”</ToneBadge></div>}
                          {i.notes && <div className="text-xs text-muted-foreground">{i.notes}</div>}
                        </td>
                        <td className="px-2 py-1.5 text-xs">{siteLabel(i, numbering)}</td>
                        <td className="px-2 py-1.5"><ToneBadge tone={URGENCY[i.urgency].tone}>{URGENCY[i.urgency].label}</ToneBadge></td>
                        <td className="px-2 py-1.5 text-end tabular-nums">
                          {i.unitPriceMinor === null ? '—' : `${formatMinor(i.unitPriceMinor, plan.currency)}${i.quantity > 1 ? ` × ${i.quantity}` : ''}`}
                          {i.priceSource && <div className="text-xs text-muted-foreground">{PRICE_SOURCE[i.priceSource] ?? i.priceSource}</div>}
                          {i.discountMinor > 0 && <div className="text-xs text-muted-foreground">− {formatMinor(Math.min(i.discountMinor, i.grossMinor), plan.currency)}</div>}
                        </td>
                        <td className="px-2 py-1.5 text-end font-medium tabular-nums">{formatMinor(i.netMinor, plan.currency)}</td>
                        <td className="px-2 py-1.5"><ToneBadge tone={ITEM_STATUS[i.status].tone}>{ITEM_STATUS[i.status].label}</ToneBadge></td>
                        {editable && (
                          <td className="whitespace-nowrap px-2 py-1.5 text-end">
                            <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Edit ${i.code}`} onClick={() => setEditing(i)}><Pencil className="h-3.5 w-3.5" /></Button>
                            <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Remove ${i.code}`} onClick={() => void remove(i)}><Trash2 className="h-3.5 w-3.5" /></Button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
      {editing && <EditItemDialog plan={plan} patientId={patientId} item={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** Phase, urgency, option group, discount and price of a draft item. */
function EditItemDialog({ plan, patientId, item, onClose }: {
  plan: TreatmentPlanDetail; patientId: string; item: TreatmentPlanItem; onClose: () => void;
}) {
  const { toast } = useToast();
  const items = usePlanItemMutations(patientId, plan.id);
  const [phase, setPhase] = useState(String(item.phase));
  const [urgency, setUrgency] = useState<PlanUrgency>(item.urgency);
  const [group, setGroup] = useState(item.alternativeGroup ?? '');
  const [discount, setDiscount] = useState(minorToText(item.discountMinor || null));
  const [price, setPrice] = useState(item.priceSource === 'manual' ? minorToText(item.unitPriceMinor) : '');
  const discountMinor = parseMoney(discount);
  const priceMinor = parseMoney(price);
  const invalid = discountMinor === 'invalid' || priceMinor === 'invalid';

  const save = async () => {
    if (invalid) return;
    try {
      await items.update.mutateAsync({
        itemId: item.id,
        item: {
          phase: Number(phase), urgency, alternativeGroup: group.trim() || null, discountMinor: discountMinor ?? 0,
          unitPriceMinor: priceMinor,
        },
      });
      onClose();
    } catch (err) {
      toast({ title: 'Could not save the item', description: apiError(err), variant: 'destructive' });
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{item.code} {item.name}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <ItemFields plan={plan} phase={phase} setPhase={setPhase} urgency={urgency} setUrgency={setUrgency}
            group={group} setGroup={setGroup} discount={discount} setDiscount={setDiscount} idPrefix="edit" />
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="edit-price">Price per unit ({plan.currency})</Label>
            <Input id="edit-price" inputMode="decimal" placeholder="Blank: from the fee schedule or list price" value={price} onChange={(e) => setPrice(e.target.value)} />
          </div>
        </div>
        {invalid && <p className="text-sm text-destructive">Amounts are numbers with up to 2 decimals.</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Back</Button>
          <Button onClick={() => void save()} disabled={invalid || items.update.isPending}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ItemFields({ plan, phase, setPhase, urgency, setUrgency, group, setGroup, discount, setDiscount, idPrefix }: {
  plan: TreatmentPlanDetail; phase: string; setPhase: (v: string) => void; urgency: PlanUrgency; setUrgency: (v: PlanUrgency) => void;
  group: string; setGroup: (v: string) => void; discount: string; setDiscount: (v: string) => void; idPrefix: string;
}) {
  const groups = useMemo(() => [...new Set(plan.items.map((i) => i.alternativeGroup).filter(Boolean))] as string[], [plan.items]);
  return (
    <>
      <div className="space-y-1">
        <Label>Phase</Label>
        <Select value={phase} onValueChange={setPhase}>
          <SelectTrigger aria-label="Phase"><SelectValue /></SelectTrigger>
          <SelectContent>{plan.phases.map((p) => <SelectItem key={p.phase} value={String(p.phase)}>{p.phase}. {p.name}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label>Urgency</Label>
        <Select value={urgency} onValueChange={(v) => setUrgency(v as PlanUrgency)}>
          <SelectTrigger aria-label="Urgency"><SelectValue /></SelectTrigger>
          <SelectContent>{(Object.keys(URGENCY) as PlanUrgency[]).map((u) => <SelectItem key={u} value={u}>{URGENCY[u].label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-group`}>Option of (alternatives)</Label>
        <Input id={`${idPrefix}-group`} list={`${idPrefix}-groups`} placeholder="e.g. Tooth 46" value={group} onChange={(e) => setGroup(e.target.value)} maxLength={40} />
        <datalist id={`${idPrefix}-groups`}>{groups.map((g) => <option key={g} value={g} />)}</datalist>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-discount`}>Discount ({plan.currency})</Label>
        <Input id={`${idPrefix}-discount`} inputMode="decimal" placeholder="0.00" value={discount} onChange={(e) => setDiscount(e.target.value)} />
      </div>
    </>
  );
}

function AddItem({ plan, patientId, numbering }: { plan: TreatmentPlanDetail; patientId: string; numbering: Numbering }) {
  const { toast } = useToast();
  const items = usePlanItemMutations(patientId, plan.id);
  const { data: diagnoses = [] } = useDiagnoses(patientId, { status: 'active' });
  const [open, setOpen] = useState(false);
  const [teeth, setTeeth] = useState<number[]>([]);
  const [phase, setPhase] = useState(String(plan.phases[0]?.phase ?? 1));
  const [urgency, setUrgency] = useState<PlanUrgency>('routine');
  const [group, setGroup] = useState('');
  const [discount, setDiscount] = useState('');
  const discountMinor = parseMoney(discount);

  if (!open) return <Button variant="outline" size="sm" onClick={() => setOpen(true)}>Add treatment</Button>;
  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold">Add treatment</h4>
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>Close</Button>
      </div>
      <ToothPicker patientId={patientId} picked={teeth} onChange={setTeeth} numbering={numbering} />
      <ProcedurePicker
        idPrefix="plan-item" teeth={teeth} numbering={numbering} diagnoses={diagnoses} submitLabel="Add to plan"
        pending={items.add.isPending}
        extra={(
          <div className="grid gap-3 sm:grid-cols-2">
            <ItemFields plan={plan} phase={phase} setPhase={setPhase} urgency={urgency} setUrgency={setUrgency}
              group={group} setGroup={setGroup} discount={discount} setDiscount={setDiscount} idPrefix="add" />
            {discountMinor === 'invalid' && <p className="text-xs text-destructive sm:col-span-2">Discount is a number with up to 2 decimals.</p>}
          </div>
        )}
        onSubmit={async ({ item, site, diagnosisId, notes }) => {
          if (discountMinor === 'invalid') return false;
          try {
            await items.add.mutateAsync({
              catalogId: item.id, ...site, diagnosisId, notes, phase: Number(phase), urgency,
              alternativeGroup: group.trim() || null, discountMinor: discountMinor ?? 0,
            });
            toast({ title: `${item.code} added to the plan` });
            setTeeth([]); setDiscount('');
            return true;
          } catch (err) {
            toast({ title: 'Could not add the item', description: apiError(err), variant: 'destructive' });
            return false;
          }
        }}
      />
    </div>
  );
}

/** The patient's decision on every open item; only one option per alternative group can be accepted. */
function DecisionForm({ plan, patientId, numbering, onDone }: {
  plan: TreatmentPlanDetail; patientId: string; numbering: Numbering; onDone: () => void;
}) {
  const { toast } = useToast();
  const decide = usePlanDecisions(patientId, plan.id);
  const openItems = plan.items.filter((i) => ['proposed', 'accepted', 'declined', 'deferred'].includes(i.status));
  const [choice, setChoice] = useState<Record<string, PlanDecision | ''>>(() =>
    Object.fromEntries(openItems.map((i) => [i.id, i.status === 'proposed' ? '' : (i.status as PlanDecision)])));

  const set = (item: TreatmentPlanItem, d: PlanDecision) => setChoice((c) => {
    const next = { ...c, [item.id]: d };
    // Accepting one option declines the others of its group.
    if (d === 'accepted' && item.alternativeGroup) {
      for (const o of openItems) if (o.id !== item.id && o.alternativeGroup === item.alternativeGroup && next[o.id] === 'accepted') next[o.id] = 'declined';
    }
    return next;
  });
  const missing = openItems.filter((i) => !choice[i.id]).length;
  const acceptedMinor = openItems.filter((i) => choice[i.id] === 'accepted').reduce((s, i) => s + i.netMinor, 0);

  const save = async () => {
    try {
      await decide.mutateAsync(openItems.map((i) => ({ itemId: i.id, decision: choice[i.id] as PlanDecision })));
      toast({ title: 'Decisions saved' });
      onDone();
    } catch (err) {
      toast({ title: 'Could not save the decisions', description: apiError(err), variant: 'destructive' });
    }
  };

  return (
    <div className="space-y-3 rounded-md border p-3">
      <h4 className="text-sm font-semibold">Patient&apos;s decision</h4>
      <ul className="divide-y">
        {openItems.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="text-sm">
              <span className="font-mono text-xs">{i.code}</span> {i.name}
              <span className="ms-2 text-xs text-muted-foreground">{siteLabel(i, numbering)} · {formatMinor(i.netMinor, plan.currency)}</span>
              {i.alternativeGroup && <ToneBadge tone="violet" className="ms-2">Option of “{i.alternativeGroup}”</ToneBadge>}
            </div>
            <ToggleGroup type="single" size="sm" variant="outline" value={choice[i.id] ?? ''}
              onValueChange={(v) => v && set(i, v as PlanDecision)} aria-label={`Decision for ${i.code}`}>
              <ToggleGroupItem value="accepted">Accept</ToggleGroupItem>
              <ToggleGroupItem value="deferred">Later</ToggleGroupItem>
              <ToggleGroupItem value="declined">Decline</ToggleGroupItem>
            </ToggleGroup>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm">Accepted: <strong className="tabular-nums">{formatMinor(acceptedMinor, plan.currency)}</strong>
          {missing > 0 && <span className="ms-2 text-muted-foreground">{missing} without a decision</span>}</span>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={onDone}>Back</Button>
          <Button size="sm" onClick={() => void save()} disabled={missing > 0 || decide.isPending}>Save decisions</Button>
        </div>
      </div>
    </div>
  );
}

function Events({ plan }: { plan: TreatmentPlanDetail }) {
  const [open, setOpen] = useState(false);
  const code = new Map(plan.items.map((i) => [i.id, i.code]));
  return (
    <section>
      <Button variant="ghost" size="sm" className="px-1" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? <ChevronDown className="me-1 h-4 w-4" /> : <ChevronRight className="me-1 h-4 w-4" />}History ({plan.events.length})
      </Button>
      {open && (
        <ol className="mt-1 space-y-1 border-s ps-3 text-sm">
          {plan.events.map((e) => (
            <li key={e.id}>
              <span className="tabular-nums text-xs text-muted-foreground">{new Date(e.createdAt).toLocaleString()}</span>{' '}
              {humanize(e.event)}{e.itemId && code.get(e.itemId) ? ` · ${code.get(e.itemId)}` : ''}
              {e.toStatus && e.fromStatus !== e.toStatus ? ` → ${humanize(e.toStatus)}` : ''}
              {e.reason && <span className="text-muted-foreground"> — {e.reason}</span>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
