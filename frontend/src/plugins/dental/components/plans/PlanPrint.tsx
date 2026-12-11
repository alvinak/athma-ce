'use client';

import { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { usePatientChart, usePlan } from '../../hooks/use-dental';
import { apiError, formatMinor } from '../../lib/format';
import type { Numbering } from '../../lib/rules/tooth-numbering';
import { siteLabel } from '../clinical/ClinicalRecords';
import { useChartLayout } from '../odontogram/ChartView';
import { Odontogram } from '../odontogram/Odontogram';
import { PrintShell } from '../PrintShell';
import { PLAN_STATUS } from './plan-style';

const NUMBERINGS: readonly Numbering[] = ['FDI', 'UNIVERSAL', 'PALMER'];

/**
 * The patient-facing treatment plan and estimate: planned teeth on the chart,
 * items by phase with prices, alternatives marked as options, totals, and
 * signature lines.
 */
export function PlanPrint({ patientId, planId, numbering }: { patientId: string; planId: string; numbering?: string }) {
  const { data: plan, isLoading, error } = usePlan(planId);
  const { data: chart } = usePatientChart(patientId);
  const view = useChartLayout(chart, 'auto');
  const [printedAt] = useState(() => new Date());
  const shown: Numbering = NUMBERINGS.includes(numbering as Numbering) ? (numbering as Numbering) : chart?.settings.defaultNumbering ?? 'FDI';
  const items = useMemo(() => (plan?.items ?? []).filter((i) => i.status !== 'cancelled'), [plan]);
  const planned = useMemo(() => new Set(items.flatMap((i) => i.teeth)), [items]);

  if (isLoading) return <Skeleton className="m-6 h-96" />;
  if (error || !plan || plan.patientId !== patientId) return <p className="p-6 text-sm text-destructive">Could not load the plan: {apiError(error)}</p>;

  const money = (m: number) => formatMinor(m, plan.currency);
  const t = plan.totals;
  const name = chart?.patient.displayName ?? '';

  return (
    <PrintShell title={`Treatment plan · ${name}`}>
      <header className="flex items-start justify-between gap-4 border-b pb-3">
        <div>
          <h1 className="text-lg font-semibold">Treatment plan and estimate</h1>
          <p className="text-sm">{name}{chart ? ` · MRN ${chart.patient.mrn}` : ''}</p>
          <p className="text-sm">{plan.title} · version {plan.version} · {PLAN_STATUS[plan.status].label}</p>
        </div>
        <div className="text-end text-xs text-muted-foreground">
          <p>{plan.estimatedAt ? `Estimated ${new Date(plan.estimatedAt).toLocaleDateString()}` : 'Not yet estimated'}</p>
          <p>Printed {printedAt.toLocaleString()}</p>
          <Button size="sm" className="no-print mt-2" onClick={() => window.print()}><Printer className="me-1 h-4 w-4" />Print</Button>
        </div>
      </header>

      {chart && <Odontogram layout={view.layout} teeth={view.teeth} numbering={shown} faded={view.faded} highlight={planned} />}
      <p className="text-xs text-muted-foreground">Ringed teeth have planned treatment.</p>

      {plan.phases.map((ph) => {
        const rows = items.filter((i) => i.phase === ph.phase);
        if (!rows.length) return null;
        return (
          <section key={ph.phase} className="break-inside-avoid">
            <h2 className="mb-1 text-sm font-semibold">Phase {ph.phase}: {ph.name}</h2>
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="py-1 text-start font-medium">Treatment</th>
                  <th className="py-1 text-start font-medium">Teeth</th>
                  <th className="py-1 text-end font-medium">Qty</th>
                  <th className="py-1 text-end font-medium">Price</th>
                  <th className="py-1 text-end font-medium">Discount</th>
                  <th className="py-1 text-end font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((i) => (
                  <tr key={i.id} className="border-b">
                    <td className="py-1">
                      {i.name}
                      {i.alternativeGroup && <span className="ms-1 text-xs text-muted-foreground">(option {i.alternativeGroup})</span>}
                      {i.status === 'declined' && <span className="ms-1 text-xs text-muted-foreground">(declined)</span>}
                    </td>
                    <td className="py-1">{siteLabel(i, shown)}</td>
                    <td className="py-1 text-end tabular-nums">{i.quantity}</td>
                    <td className="py-1 text-end tabular-nums">{i.unitPriceMinor === null ? '—' : money(i.unitPriceMinor)}</td>
                    <td className="py-1 text-end tabular-nums">{i.discountMinor ? money(i.discountMinor) : ''}</td>
                    <td className="py-1 text-end tabular-nums">{money(i.netMinor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}

      <section className="break-inside-avoid space-y-1 border-t pt-3 text-sm">
        <p className="flex justify-between"><span>Estimated total</span><span className="font-semibold tabular-nums">
          {t.totalMinMinor === t.totalMaxMinor ? money(t.totalMinMinor) : `${money(t.totalMinMinor)} – ${money(t.totalMaxMinor)}`}
        </span></p>
        {t.acceptedMinor > 0 && <p className="flex justify-between"><span>Accepted treatment</span><span className="tabular-nums">{money(t.acceptedMinor)}</span></p>}
        <p className="text-xs text-muted-foreground">
          Where options are listed, only one of them is done; the range covers the cheapest and dearest choice.
          This is an estimate: the final amount depends on the treatment actually carried out.
        </p>
      </section>

      <section className="grid break-inside-avoid grid-cols-2 gap-10 pt-10 text-sm">
        <div className="border-t pt-1">Patient or guardian signature and date</div>
        <div className="border-t pt-1">Dentist signature and date</div>
      </section>
    </PrintShell>
  );
}
