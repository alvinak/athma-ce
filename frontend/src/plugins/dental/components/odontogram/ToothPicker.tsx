'use client';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { usePatientChart } from '../../hooks/use-dental';
import { apiError } from '../../lib/format';
import type { Numbering } from '../../lib/rules/tooth-numbering';
import { teethText } from '../clinical/ClinicalEntryForms';
import { useChartLayout } from './ChartView';
import { Odontogram } from './Odontogram';

/**
 * The patient's current chart as a multi-select tooth picker: clicking a
 * tooth adds or removes it. `picked` is FDI, sorted.
 */
export function ToothPicker({ patientId, picked, onChange, numbering }: {
  patientId: string;
  picked: number[];
  onChange: (teeth: number[]) => void;
  numbering: Numbering;
}) {
  const { data: chart, isLoading, error } = usePatientChart(patientId);
  const view = useChartLayout(chart, 'auto');
  if (isLoading) return <Skeleton className="h-40 w-full" />;
  if (error || !chart) return <p className="text-sm text-destructive">Could not load the chart: {apiError(error)}</p>;
  const toggle = (tooth: number) =>
    onChange(picked.includes(tooth) ? picked.filter((t) => t !== tooth) : [...picked, tooth].sort((a, b) => a - b));
  return (
    <div className="space-y-2">
      <Odontogram layout={view.layout} teeth={view.teeth} faded={view.faded} numbering={numbering}
        highlight={new Set(picked)} onSelect={toggle} className="max-w-3xl" />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Picked teeth:</span>
        <span className="font-medium">{picked.length ? teethText(picked, numbering) : 'none (whole mouth)'}</span>
        {picked.length > 0 && <Button variant="ghost" size="sm" onClick={() => onChange([])}>Clear</Button>}
      </div>
    </div>
  );
}
