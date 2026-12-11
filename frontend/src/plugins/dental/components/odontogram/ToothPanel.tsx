'use client';

import { useEffect, useMemo, useState } from 'react';
import { History, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToneBadge } from '@/components/ui/tone-badge';
import { useToast } from '@/components/ui/use-toast';
import { useAddChartEntries, useChartCodes, useChartHistory, useCloseChartEntry, useSetToothStatus } from '../../hooks/use-dental';
import { apiError, humanize } from '../../lib/format';
import { normalizeSurfaces, validSurfaces } from '../../lib/rules/surfaces';
import { formatTooth, isPrimary, toothKind, type Numbering } from '../../lib/rules/tooth-numbering';
import type { ChartCodeDefinition } from '../../lib/rules/tooth-state';
import type { ChartEntry, ToothStatus } from '../../types';
import { CODE_COLOR } from './chart-style';

const KIND_LABEL: Record<ChartCodeDefinition['kind'], string> = {
  condition: 'Conditions', restoration: 'Restorations', absence: 'Absent', replacement: 'Replacements',
};
const SURFACE_NAME: Record<string, string> = { M: 'Mesial', O: 'Occlusal', I: 'Incisal', D: 'Distal', B: 'Buccal', L: 'Lingual', P: 'Palatal' };

function EntryRow({ entry, canWrite, onClose, busy }: {
  entry: ChartEntry; canWrite: boolean; busy: boolean;
  onClose: (action: 'resolve' | 'entered-in-error', reason?: string) => void;
}) {
  const [errorMode, setErrorMode] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <li className="space-y-2 py-2">
      <div className="flex items-start gap-2">
        <span className="mt-1 h-3 w-3 shrink-0 rounded-sm" style={{ background: CODE_COLOR[entry.code] ?? '#64748b' }} aria-hidden />
        <div className="min-w-0 flex-1 text-sm">
          <div className="font-medium">{humanize(entry.code)}{entry.surfaces && <span className="ml-1 font-mono text-xs">{entry.surfaces}</span>}</div>
          <div className="text-xs text-muted-foreground">Recorded {new Date(entry.recordedAt).toLocaleDateString()}{entry.notes ? ` · ${entry.notes}` : ''}</div>
        </div>
        {canWrite && !errorMode && (
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => onClose('resolve')}>Resolve</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setErrorMode(true)}>Error</Button>
          </div>
        )}
      </div>
      {errorMode && (
        <div className="flex gap-2 ps-5">
          <Input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is this entry wrong?" aria-label="Reason" className="h-8" />
          <Button size="sm" variant="destructive" disabled={!reason.trim() || busy} onClick={() => onClose('entered-in-error', reason.trim())}>Mark</Button>
          <Button size="sm" variant="ghost" onClick={() => { setErrorMode(false); setReason(''); }}>Cancel</Button>
        </div>
      )}
    </li>
  );
}

export interface ToothPanelProps {
  patientId: string;
  tooth: number;
  numbering: Numbering;
  entries: ChartEntry[];
  toothStatus: ToothStatus | null;
  canWrite: boolean;
  /** Viewing the chart as of a past date: show it, but do not edit. */
  readOnly: boolean;
  surfaces: string;
  onSurfacesChange: (surfaces: string) => void;
  encounterId?: string;
}

/** Findings for the selected tooth, the add-finding form and the tooth's full history. */
export function ToothPanel({
  patientId, tooth, numbering, entries, toothStatus, canWrite, readOnly, surfaces, onSurfacesChange, encounterId,
}: ToothPanelProps) {
  const { toast } = useToast();
  const { data: codes } = useChartCodes();
  const add = useAddChartEntries(patientId);
  const close = useCloseChartEntry(patientId);
  const setStatus = useSetToothStatus(patientId);
  const [code, setCode] = useState('');
  const [notes, setNotes] = useState('');
  const [foundOn, setFoundOn] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const history = useChartHistory(patientId, tooth, showHistory);
  const editable = canWrite && !readOnly;

  useEffect(() => { setCode(''); setNotes(''); setFoundOn(''); onSurfacesChange(''); setShowHistory(false); }, [tooth]); // eslint-disable-line react-hooks/exhaustive-deps

  const def = codes?.find((c) => c.code === code);
  const grouped = useMemo(() => {
    const g = new Map<ChartCodeDefinition['kind'], ChartCodeDefinition[]>();
    for (const c of codes ?? []) g.set(c.kind, [...(g.get(c.kind) ?? []), c]);
    return [...g];
  }, [codes]);
  const allowed = validSurfaces(tooth);
  const toggleSurface = (s: string) => {
    const next = surfaces.includes(s) ? surfaces.replace(s, '') : surfaces + s;
    onSurfacesChange(normalizeSurfaces(tooth, next));
  };

  const canAdd = !!def && (def.surfaces !== 'required' || surfaces.length > 0) && !add.isPending;

  const submit = async () => {
    if (!def) return;
    try {
      await add.mutateAsync({
        encounterId,
        entries: [{
          tooth, code: def.code, surfaces: def.surfaces === 'none' ? '' : surfaces,
          notes: notes.trim() || undefined, recordedAt: foundOn ? new Date(`${foundOn}T12:00:00`).toISOString() : undefined,
        }],
      });
      toast({ title: `${def.label} added to tooth ${formatTooth(tooth, numbering)}` });
      setCode(''); setNotes(''); setFoundOn(''); onSurfacesChange('');
    } catch (err) {
      toast({ title: 'Could not add the finding', description: apiError(err), variant: 'destructive' });
    }
  };

  const closeEntry = (id: string, action: 'resolve' | 'entered-in-error', reason?: string) =>
    close.mutateAsync({ id, action, reason })
      .then(() => toast({ title: action === 'resolve' ? 'Finding resolved' : 'Marked as entered in error' }))
      .catch((err) => toast({ title: 'Could not update', description: apiError(err), variant: 'destructive' }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">
          Tooth {formatTooth(tooth, numbering)}
          {numbering !== 'FDI' && <span className="ml-2 text-xs font-normal text-muted-foreground">FDI {tooth}</span>}
        </h3>
        <span className="text-xs capitalize text-muted-foreground">{isPrimary(tooth) ? 'Primary' : 'Permanent'} {toothKind(tooth)}</span>
      </div>

      {editable && (
        <div className="flex items-center gap-2 text-sm">
          <Label htmlFor="tooth-status" className="shrink-0 text-muted-foreground">Eruption</Label>
          <Select value={toothStatus ?? 'auto'}
            onValueChange={(v) => setStatus.mutateAsync({ tooth, status: v === 'auto' ? null : (v as ToothStatus) })
              .catch((err) => toast({ title: 'Could not update', description: apiError(err), variant: 'destructive' }))}>
            <SelectTrigger id="tooth-status" className="h-8 w-[200px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Not recorded</SelectItem>
              <SelectItem value="erupted">Erupted</SelectItem>
              <SelectItem value="unerupted">Unerupted</SelectItem>
              <SelectItem value="exfoliated">Exfoliated</SelectItem>
              <SelectItem value="congenitally_missing">Congenitally missing</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      <div>
        <h4 className="text-sm font-medium">Current findings</h4>
        {entries.length === 0 ? (
          <p className="py-2 text-sm text-muted-foreground">None recorded.</p>
        ) : (
          <ul className="divide-y">
            {entries.map((e) => (
              <EntryRow key={e.id} entry={e} canWrite={editable} busy={close.isPending} onClose={(a, r) => void closeEntry(e.id, a, r)} />
            ))}
          </ul>
        )}
      </div>

      {editable && (
        <div className="space-y-3 rounded-lg border p-3">
          <h4 className="text-sm font-medium">Add finding</h4>
          <Select value={code} onValueChange={(v) => { setCode(v); onSurfacesChange(''); }}>
            <SelectTrigger aria-label="Finding"><SelectValue placeholder="Choose a finding…" /></SelectTrigger>
            <SelectContent>
              {grouped.map(([kind, list]) => (
                <SelectGroup key={kind}>
                  <SelectLabel>{KIND_LABEL[kind]}</SelectLabel>
                  {list.map((c) => <SelectItem key={c.code} value={c.code}>{c.label}</SelectItem>)}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
          {def && def.surfaces !== 'none' && (
            <div className="space-y-1">
              <div className="text-xs text-muted-foreground">
                Surfaces {def.surfaces === 'required' ? '(at least one)' : '(optional)'}: pick here or click the tooth
              </div>
              <div className="flex flex-wrap gap-1" role="group" aria-label="Surfaces">
                {allowed.map((s) => (
                  <Button key={s} type="button" size="sm" variant={surfaces.includes(s) ? 'default' : 'outline'}
                    aria-pressed={surfaces.includes(s)} title={SURFACE_NAME[s]} onClick={() => toggleSurface(s)} className="w-9 font-mono">
                    {s}
                  </Button>
                ))}
              </div>
            </div>
          )}
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Note (optional)" aria-label="Note" />
          <div className="flex items-center gap-2">
            <Label htmlFor="found-on" className="shrink-0 text-xs text-muted-foreground">Found earlier on</Label>
            <Input id="found-on" type="date" className="h-8" value={foundOn} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setFoundOn(e.target.value)} />
          </div>
          <Button className="w-full" disabled={!canAdd} onClick={() => void submit()}>
            <Plus className="h-4 w-4 mr-2" aria-hidden />Add to chart
          </Button>
        </div>
      )}

      <div>
        <Button variant="ghost" size="sm" onClick={() => setShowHistory((v) => !v)} aria-expanded={showHistory}>
          <History className="h-4 w-4 mr-2" aria-hidden />{showHistory ? 'Hide history' : 'Show full history'}
        </Button>
        {showHistory && (
          history.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : (
            <ol className="mt-2 space-y-2 border-s ps-3 text-sm">
              {(history.data ?? []).map((e) => (
                <li key={e.id}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={e.status === 'entered_in_error' ? 'line-through' : ''}>{humanize(e.code)} {e.surfaces}</span>
                    {e.status !== 'present' && (
                      <ToneBadge tone={e.status === 'resolved' ? 'slate' : 'red'}>{e.status === 'resolved' ? 'Resolved' : 'Entered in error'}</ToneBadge>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {new Date(e.recordedAt).toLocaleDateString()}
                    {e.resolvedAt && ` → ${new Date(e.resolvedAt).toLocaleDateString()}`}
                    {e.resolutionReason && ` · ${e.resolutionReason}`}
                  </div>
                </li>
              ))}
              {history.data?.length === 0 && <li className="text-muted-foreground">No history for this tooth.</li>}
            </ol>
          )
        )}
      </div>
    </div>
  );
}
