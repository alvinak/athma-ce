'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Camera, GitCompare, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useToast } from '@/components/ui/use-toast';
import { useCreateSnapshot, usePatientChart } from '../../hooks/use-dental';
import { apiError } from '../../lib/format';
import { useHasPermission } from '../../lib/permissions';
import { buildDentition, type DentitionKind } from '../../lib/rules/dentition';
import type { Numbering } from '../../lib/rules/tooth-numbering';
import { normalizeSurfaces } from '../../lib/rules/surfaces';
import type { ToothState } from '../../lib/rules/tooth-state';
import { ChartCompare } from './ChartCompare';
import { ChartLegend } from './ChartLegend';
import { Odontogram } from './Odontogram';
import { ToothPanel } from './ToothPanel';

const FADED_STATUSES = new Set(['unerupted', 'exfoliated', 'congenitally_missing']);

export function useChartLayout(chart: { dentition: { kind: DentitionKind; eruptedPermanent: number[] }; teeth: ToothState[]; toothStatuses: Array<{ tooth: number; status: string }> } | undefined, override: DentitionKind | 'auto') {
  return useMemo(() => {
    const kind = override === 'auto' ? chart?.dentition.kind ?? 'permanent' : override;
    return {
      kind,
      layout: buildDentition(kind, chart?.dentition.eruptedPermanent ?? []),
      teeth: new Map((chart?.teeth ?? []).map((t) => [t.tooth, t])),
      faded: new Set((chart?.toothStatuses ?? []).filter((s) => FADED_STATUSES.has(s.status)).map((s) => s.tooth)),
    };
  }, [chart, override]);
}

/** The patient's dental chart: odontogram, findings per tooth, snapshots, compare and print. */
export function ChartView({ patientId, encounterId }: { patientId: string; encounterId?: string }) {
  const { locale } = useParams() as { locale: string };
  const { toast } = useToast();
  const [asOfDate, setAsOfDate] = useState('');
  const asOf = asOfDate ? new Date(`${asOfDate}T23:59:59`).toISOString() : undefined;
  const { data: chart, isLoading, error } = usePatientChart(patientId, asOf);
  const canWrite = useHasPermission('dental.chart.write');
  const [numbering, setNumbering] = useState<Numbering | null>(null);
  const [dentition, setDentition] = useState<DentitionKind | 'auto'>('auto');
  const [selected, setSelected] = useState<number | null>(null);
  const [surfaces, setSurfaces] = useState('');
  const [comparing, setComparing] = useState(false);
  const [changed, setChanged] = useState<Set<number>>(new Set());
  const [snapOpen, setSnapOpen] = useState(false);
  const [snapLabel, setSnapLabel] = useState('');
  const snapshot = useCreateSnapshot(patientId);
  const onChangedTeeth = useCallback((t: Set<number>) => setChanged(t), []);

  useEffect(() => { if (chart && !numbering) setNumbering(chart.settings.defaultNumbering); }, [chart, numbering]);
  const view = useChartLayout(chart, dentition);
  const shownNumbering = numbering ?? 'FDI';

  if (isLoading) return <Skeleton className="h-72 w-full" />;
  if (error || !chart) return <p className="text-sm text-destructive">Could not load the chart: {apiError(error)}</p>;

  const toothEntries = selected ? chart.entries.filter((e) => e.tooth === selected) : [];
  const toothStatus = selected ? chart.toothStatuses.find((s) => s.tooth === selected)?.status ?? null : null;

  const saveSnapshot = async () => {
    try {
      await snapshot.mutateAsync(snapLabel.trim());
      toast({ title: 'Snapshot saved' });
      setSnapOpen(false);
      setSnapLabel('');
    } catch (err) {
      toast({ title: 'Could not save the snapshot', description: apiError(err), variant: 'destructive' });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <ToggleGroup type="single" size="sm" variant="outline" value={shownNumbering}
          onValueChange={(v) => v && setNumbering(v as Numbering)} aria-label="Tooth numbering">
          <ToggleGroupItem value="FDI">FDI</ToggleGroupItem>
          <ToggleGroupItem value="UNIVERSAL">Universal</ToggleGroupItem>
          <ToggleGroupItem value="PALMER">Palmer</ToggleGroupItem>
        </ToggleGroup>
        <Select value={dentition} onValueChange={(v) => { setDentition(v as DentitionKind | 'auto'); setSelected(null); }}>
          <SelectTrigger className="h-9 w-[190px]" aria-label="Dentition"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">Auto ({chart.dentition.kind})</SelectItem>
            <SelectItem value="permanent">Permanent</SelectItem>
            <SelectItem value="mixed">Mixed</SelectItem>
            <SelectItem value="primary">Primary</SelectItem>
          </SelectContent>
        </Select>
        <div className="flex items-center gap-2">
          <Label htmlFor="chart-as-of" className="text-sm text-muted-foreground">As of</Label>
          <Input id="chart-as-of" type="date" className="h-9 w-[160px]" value={asOfDate}
            max={new Date().toISOString().slice(0, 10)} onChange={(e) => setAsOfDate(e.target.value)} />
          {asOfDate && <Button variant="ghost" size="sm" onClick={() => setAsOfDate('')}>Today</Button>}
        </div>
        <div className="ms-auto flex gap-2">
          <Button variant={comparing ? 'secondary' : 'outline'} size="sm" onClick={() => setComparing((v) => !v)} aria-pressed={comparing}>
            <GitCompare className="h-4 w-4 mr-2" aria-hidden />Compare
          </Button>
          {canWrite && !asOfDate && (
            <Button variant="outline" size="sm" onClick={() => setSnapOpen(true)}>
              <Camera className="h-4 w-4 mr-2" aria-hidden />Snapshot
            </Button>
          )}
          <Button variant="outline" size="sm" asChild>
            <Link href={`/${locale}/dental/patients/${patientId}/print?numbering=${shownNumbering}${asOfDate ? `&asOf=${asOfDate}` : ''}`} target="_blank">
              <Printer className="h-4 w-4 mr-2" aria-hidden />Print
            </Link>
          </Button>
        </div>
      </div>

      {asOfDate && (
        <p className="rounded-md bg-muted px-3 py-2 text-sm">Showing the chart as it was at the end of {new Date(`${asOfDate}T12:00:00`).toLocaleDateString()}. Editing is off.</p>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardContent className="space-y-3 pt-6">
            <Odontogram
              layout={view.layout}
              teeth={view.teeth}
              numbering={shownNumbering}
              selected={selected}
              onSelect={(t) => setSelected((cur) => (cur === t ? null : t))}
              highlight={comparing ? changed : undefined}
              faded={view.faded}
              pickedSurfaces={surfaces}
              onSurfaceClick={canWrite && !asOfDate ? (t, s) => setSurfaces((cur) => normalizeSurfaces(t, cur.includes(s) ? cur.replace(s, '') : cur + s)) : undefined}
            />
            <ChartLegend />
            {comparing && (
              <div className="border-t pt-3">
                <ChartCompare patientId={patientId} numbering={shownNumbering} onChangedTeeth={onChangedTeeth} />
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            {selected ? (
              <ToothPanel
                patientId={patientId}
                tooth={selected}
                numbering={shownNumbering}
                entries={toothEntries}
                toothStatus={toothStatus}
                canWrite={canWrite}
                readOnly={!!asOfDate}
                surfaces={surfaces}
                onSurfacesChange={setSurfaces}
                encounterId={encounterId}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                Select a tooth to see its findings{canWrite ? ' and add new ones' : ''}. Use the arrow keys to move between teeth.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={snapOpen} onOpenChange={setSnapOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Save chart snapshot</DialogTitle></DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="snap-label">Label</Label>
            <Input id="snap-label" value={snapLabel} onChange={(e) => setSnapLabel(e.target.value)} placeholder="e.g. Before treatment" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSnapOpen(false)}>Cancel</Button>
            <Button onClick={() => void saveSnapshot()} disabled={snapshot.isPending}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
