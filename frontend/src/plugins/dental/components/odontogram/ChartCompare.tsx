'use client';

import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useChartComparison, useChartSnapshots } from '../../hooks/use-dental';
import { humanize } from '../../lib/format';
import { formatTooth, type Numbering } from '../../lib/rules/tooth-numbering';

const item = (s: string) => {
  const [code, surfaces] = s.split(':');
  return `${humanize(code!)}${surfaces ? ` ${surfaces}` : ''}`;
};

/** Compares the chart at a snapshot or date with now; reports the changed teeth to the parent for highlighting. */
export function ChartCompare({ patientId, numbering, onChangedTeeth }: {
  patientId: string;
  numbering: Numbering;
  onChangedTeeth: (teeth: Set<number>) => void;
}) {
  const { data: snapshots } = useChartSnapshots(patientId);
  const [from, setFrom] = useState('');
  const [date, setDate] = useState('');
  const ref = from === 'date' ? (date ? new Date(`${date}T23:59:59`).toISOString() : '') : from;
  const { data, isLoading, error } = useChartComparison(patientId, ref, 'now');

  useEffect(() => { onChangedTeeth(new Set((data?.changes ?? []).map((c) => c.tooth))); }, [data, onChangedTeeth]);
  useEffect(() => () => onChangedTeeth(new Set()), [onChangedTeeth]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label>Compare from</Label>
          <Select value={from} onValueChange={setFrom}>
            <SelectTrigger className="w-[260px]" aria-label="Compare from"><SelectValue placeholder="Choose a snapshot or date" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="date">A date…</SelectItem>
              {(snapshots ?? []).map((s) => (
                <SelectItem key={s.id} value={s.id}>{s.label} · {new Date(s.takenAt).toLocaleDateString()}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {from === 'date' && (
          <div className="space-y-1">
            <Label htmlFor="compare-date">Date</Label>
            <Input id="compare-date" type="date" value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} />
          </div>
        )}
        <span className="pb-2 text-sm text-muted-foreground">to now</span>
      </div>
      {!ref ? null : isLoading ? (
        <p className="text-sm text-muted-foreground">Comparing…</p>
      ) : error ? (
        <p className="text-sm text-destructive">Could not compare.</p>
      ) : data && data.changes.length === 0 ? (
        <p className="text-sm text-muted-foreground">No changes since {data.from.label}.</p>
      ) : (
        <ul className="divide-y rounded-lg border text-sm">
          {data?.changes.map((c) => (
            <li key={c.tooth} className="flex flex-wrap gap-x-4 gap-y-1 px-3 py-2">
              <span className="w-16 font-medium">Tooth {formatTooth(c.tooth, numbering)}</span>
              {c.added.map((a) => <span key={`+${a}`} className="text-emerald-700 dark:text-emerald-400">+ {item(a)}</span>)}
              {c.removed.map((r) => <span key={`-${r}`} className="text-muted-foreground line-through">− {item(r)}</span>)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
