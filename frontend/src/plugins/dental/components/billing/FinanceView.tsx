'use client';

import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ToneBadge } from '@/components/ui/tone-badge';
import { useToast } from '@/components/ui/use-toast';
import { useFinancialSummary, useLabAction } from '../../hooks/use-dental';
import { apiError, formatMinor, humanize } from '../../lib/format';
import { useHasPermission } from '../../lib/permissions';
import type { Numbering } from '../../lib/rules/tooth-numbering';
import { siteLabel } from '../clinical/ClinicalRecords';
import { teethText } from '../clinical/ClinicalEntryForms';
import { PLAN_STATUS } from '../plans/plan-style';
import type { PlanStatus } from '../../types';
import { CHARGE_STATUS, ProcedureCharge } from './ChargeStatus';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

function Figure({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-md border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{value}</div>
      {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

/**
 * The patient's dental money in one place: RCM charges and ledger balance,
 * what is left to do on accepted plans, and completed work that is not
 * charged yet (with Post / Retry). Invoices and payments stay in RCM billing.
 */
export function FinanceView({ patientId, numbering }: { patientId: string; numbering: Numbering }) {
  const { toast } = useToast();
  const canPost = useHasPermission('dental.billing.post');
  const { data, isLoading, error } = useFinancialSummary(patientId);
  const lab = useLabAction();

  if (isLoading) return <Skeleton className="h-64 w-full" />;
  if (error || !data) return <p className="text-sm text-destructive">Could not load the financial summary: {apiError(error)}</p>;

  const money = (m: number | null | undefined) => formatMinor(m, data.currency);
  const balance = data.ledger?.balanceMinor;
  const uncharged = data.notCharged.procedures.length + data.notCharged.labCases.length;

  return (
    <div className="space-y-4">
      {data.rcmError && (
        <p role="alert" className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          <AlertTriangle className="h-4 w-4" aria-hidden />Billing (RCM) could not be reached, so charges and balance are missing: {data.rcmError}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Figure label="Balance due" value={balance == null ? '—' : money(balance)}
          hint={data.ledger ? (balance! < 0 ? 'In credit' : 'From the billing ledger') : 'No invoices or payments yet'} />
        <Figure label="Dental charges not invoiced" value={money(data.charges.dentalUnbilledMinor)}
          hint={`All charges: ${money(data.charges.unbilledMinor)}`} />
        <Figure label="Dental charges invoiced" value={money(data.charges.dentalInvoicedMinor)}
          hint={`All charges: ${money(data.charges.invoicedMinor)}`} />
        <Figure label="Still to do on plans" value={money(data.plannedRemainingMinor)}
          hint={`${data.plans.length} accepted plan${data.plans.length === 1 ? '' : 's'}`} />
      </div>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Completed work not charged ({uncharged})</CardTitle></CardHeader>
        <CardContent>
          {!uncharged ? <p className="text-sm text-muted-foreground">Every completed procedure and received lab case is charged.</p> : (
            <ul className="divide-y rounded-md border">
              {data.notCharged.procedures.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                  <span className="font-mono text-xs">{p.code}</span>
                  <span className="font-medium">{p.name}</span>
                  <span className="text-xs text-muted-foreground">{siteLabel(p, numbering)} · done {when(p.completedAt)}</span>
                  {p.chargeError && <span className="basis-full text-xs text-destructive">{p.chargeError}</span>}
                  <span className="ms-auto"><ProcedureCharge patientId={patientId} procedure={{ ...p, status: 'completed' }} /></span>
                </li>
              ))}
              {data.notCharged.labCases.map((l) => {
                const s = CHARGE_STATUS[l.chargeStatus] ?? CHARGE_STATUS.not_posted;
                return (
                  <li key={l.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                    <span className="font-mono text-xs">{l.caseNumber}</span>
                    <span className="font-medium">Lab fee · {humanize(l.workType)}</span>
                    <span className="text-xs text-muted-foreground">
                      {l.teeth.length ? `Teeth ${teethText(l.teeth, numbering)} · ` : ''}{formatMinor(l.labFeeMinor, l.currency)}
                    </span>
                    {l.chargeError && <span className="basis-full text-xs text-destructive">{l.chargeError}</span>}
                    <span className="ms-auto inline-flex items-center gap-1">
                      <ToneBadge tone={s.tone}>{s.label}</ToneBadge>
                      {canPost && l.chargeStatus !== 'posting' && (
                        <Button size="sm" variant="ghost" disabled={lab.isPending}
                          onClick={() => lab.mutate({ id: l.id, action: 'post-charge' }, {
                            onSuccess: () => toast({ title: 'Lab fee charged' }),
                            onError: (err) => toast({ title: 'Lab fee not charged', description: apiError(err), variant: 'destructive' }),
                          })}>
                          {l.chargeStatus === 'failed' ? 'Retry' : 'Post'}
                        </Button>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {data.plans.length > 0 && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Accepted plans</CardTitle></CardHeader>
          <CardContent>
            <ul className="divide-y rounded-md border">
              {data.plans.map((p) => {
                const st = PLAN_STATUS[p.status as PlanStatus];
                return (
                  <li key={p.planId} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                    <span className="font-medium">{p.title}</span>
                    <span className="text-xs text-muted-foreground">v{p.version}</span>
                    {st && <ToneBadge tone={st.tone}>{st.label}</ToneBadge>}
                    <span className="ms-auto text-xs text-muted-foreground">
                      Done {formatMinor(p.completedMinor, p.currency)} · to do <span className="font-medium text-foreground">{formatMinor(p.remainingMinor, p.currency)}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Recent charges</CardTitle></CardHeader>
        <CardContent>
          {!data.charges.recent.length ? <p className="text-sm text-muted-foreground">No charges.</p> : (
            <ul className="divide-y rounded-md border">
              {data.charges.recent.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                  <span className="w-24 text-xs text-muted-foreground">{when(c.date)}</span>
                  <span className="font-medium">{c.description}</span>
                  {c.dental && <ToneBadge tone="teal">Dental</ToneBadge>}
                  <ToneBadge tone={c.status === 'invoiced' ? 'blue' : 'slate'}>{humanize(c.status)}</ToneBadge>
                  <span className="ms-auto tabular-nums">{money(c.amountMinor)}</span>
                  {c.notes && <span className="basis-full truncate text-xs text-muted-foreground" title={c.notes}>{c.notes}</span>}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-muted-foreground">Invoices, receipts and refunds are handled in Billing.</p>
        </CardContent>
      </Card>
    </div>
  );
}
