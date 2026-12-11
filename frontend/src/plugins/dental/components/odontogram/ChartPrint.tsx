'use client';

import { useState } from 'react';
import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { usePatientChart } from '../../hooks/use-dental';
import { apiError } from '../../lib/format';
import { PrintShell } from '../PrintShell';
import { CHART_CODES } from '../../lib/rules/tooth-state';
import { formatTooth, type Numbering } from '../../lib/rules/tooth-numbering';
import { useChartLayout } from './ChartView';
import { ChartLegend } from './ChartLegend';
import { Odontogram } from './Odontogram';

const LABELS = new Map(CHART_CODES.map((c) => [c.code, c.label]));
const NUMBERINGS: readonly Numbering[] = ['FDI', 'UNIVERSAL', 'PALMER'];

/** Printable dental chart (see PrintShell for how it reaches the paper). */
export function ChartPrint({ patientId, numbering, asOfDate }: { patientId: string; numbering?: string; asOfDate?: string }) {
  const asOf = asOfDate && /^\d{4}-\d{2}-\d{2}$/.test(asOfDate) ? new Date(`${asOfDate}T23:59:59`).toISOString() : undefined;
  const { data: chart, isLoading, error } = usePatientChart(patientId, asOf);
  const view = useChartLayout(chart, 'auto');
  const [printedAt] = useState(() => new Date());
  const shown: Numbering = NUMBERINGS.includes(numbering as Numbering) ? (numbering as Numbering) : chart?.settings.defaultNumbering ?? 'FDI';

  if (isLoading) return <Skeleton className="m-6 h-96" />;
  if (error || !chart) return <p className="p-6 text-sm text-destructive">Could not load the chart: {apiError(error)}</p>;

  const entries = [...chart.entries].sort((a, b) => a.tooth - b.tooth || a.recordedAt.localeCompare(b.recordedAt));

  return (
    <PrintShell title={`Dental chart · ${chart.patient.displayName}`} landscape>
      <header className="flex items-start justify-between gap-4 border-b pb-3">
        <div>
          <h1 className="text-lg font-semibold">Dental chart</h1>
          <p className="text-sm">{chart.patient.displayName} · MRN {chart.patient.mrn}{chart.patient.ageYears !== null ? ` · ${chart.patient.ageYears} y` : ''}</p>
        </div>
        <div className="text-end text-xs text-muted-foreground">
          <p>{asOf ? `Chart as of ${new Date(asOf).toLocaleDateString()}` : 'Current chart'} · {shown} numbering</p>
          <p>Printed {printedAt.toLocaleString()}</p>
          <Button size="sm" className="no-print mt-2" onClick={() => window.print()}><Printer className="me-1 h-4 w-4" />Print</Button>
        </div>
      </header>

      <Odontogram layout={view.layout} teeth={view.teeth} numbering={shown} faded={view.faded} />
      <ChartLegend />

      <section>
        <h2 className="mb-2 text-sm font-semibold">Findings ({entries.length})</h2>
        {entries.length === 0 ? <p className="text-sm text-muted-foreground">No findings recorded.</p> : (
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b text-start text-xs text-muted-foreground">
                <th className="py-1 text-start font-medium">Tooth</th>
                <th className="py-1 text-start font-medium">Finding</th>
                <th className="py-1 text-start font-medium">Surfaces</th>
                <th className="py-1 text-start font-medium">Recorded</th>
                <th className="py-1 text-start font-medium">Note</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="break-inside-avoid border-b">
                  <td className="py-1 tabular-nums">{formatTooth(e.tooth, shown)}</td>
                  <td className="py-1">{LABELS.get(e.code) ?? e.code}</td>
                  <td className="py-1">{e.surfaces || '—'}</td>
                  <td className="py-1 tabular-nums">{new Date(e.recordedAt).toLocaleDateString()}</td>
                  <td className="py-1">{e.notes ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </PrintShell>
  );
}
