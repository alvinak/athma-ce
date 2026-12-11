'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useToast } from '@/components/ui/use-toast';
import { cn } from '@/lib/utils';
import { useSavePerio } from '../../hooks/use-dental';
import { apiError } from '../../lib/format';
import {
  furcationEntrances, probingSequence, summarizePerio, validateSite, type PerioSite, type SiteRecord, type ToothRecordInput,
} from '../../lib/rules/perio';
import { PERMANENT_TEETH } from '../../lib/rules/tooth-numbering';
import type { PerioExamDetail } from '../../types';
import { applyKey, type EntryMode, type Flag } from './perio-entry';
import { LOWER_TEETH, UPPER_TEETH, depthTone, siteKey, siteLabel, sitesOnScreen } from './perio-layout';
import { PerioSummaryStrip } from './PerioSummaryStrip';

const AUTOSAVE_MS = 1200;

const blank = (tooth: number, site: PerioSite): SiteRecord => ({
  tooth, site, probingDepth: null, gingivalMargin: null, cal: null, bleeding: false, suppuration: false, plaque: false,
});

export interface PerioGridProps {
  exam: PerioExamDetail;
  patientId: string;
  alertMm: number;
  readOnly: boolean;
  /** CAL change per site against another exam (positive = worse), for the comparison heatmap. */
  deltas?: Map<string, number>;
  onSaveState?: (state: 'saved' | 'saving' | 'unsaved' | 'error') => void;
}

/**
 * Six-site perio chart. Type depths and the cursor follows the usual probing
 * path (upper buccal, upper palatal, lower lingual, lower buccal), skipping
 * missing teeth. Changes save automatically a moment after typing stops.
 */
export function PerioGrid({ exam, patientId, alertMm, readOnly, deltas, onSaveState }: PerioGridProps) {
  const { toast } = useToast();
  const save = useSavePerio(patientId, exam.id);
  const [sites, setSites] = useState(() => new Map(exam.sites.map((s) => [siteKey(s.tooth, s.site), s])));
  const [teeth, setTeeth] = useState(() => new Map(exam.teeth.map((t) => [t.tooth, t])));
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<EntryMode>('pd');
  const [pending, setPending] = useState('');
  const [toothFocus, setToothFocus] = useState<number | null>(null);
  const inputs = useRef(new Map<string, HTMLInputElement>());
  /** Sites whose last save failed; they go out again with the next edit, not on a timer. */
  const failed = useRef(new Set<string>());

  useEffect(() => {
    setSites(new Map(exam.sites.map((s) => [siteKey(s.tooth, s.site), s])));
    setTeeth(new Map(exam.teeth.map((t) => [t.tooth, t])));
    setDirty(new Set());
  }, [exam.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const missing = useMemo(() => new Set([...teeth.values()].filter((t) => t.missing).map((t) => t.tooth)), [teeth]);
  const sequence = useMemo(() => probingSequence(PERMANENT_TEETH.filter((t) => !missing.has(t))), [missing]);
  const seqIndex = useMemo(() => new Map(sequence.map((s, i) => [siteKey(s.tooth, s.site), i])), [sequence]);
  const summary = useMemo(() => summarizePerio([...sites.values()], [...teeth.values()], alertMm), [sites, teeth, alertMm]);

  // Autosave dirty sites.
  const flush = useCallback(async () => {
    if (!dirty.size) return;
    const keys = [...new Set([...failed.current, ...dirty])];
    setDirty(new Set());
    failed.current.clear();
    onSaveState?.('saving');
    try {
      await save.mutateAsync({ sites: keys.map((k) => sites.get(k)!).filter(Boolean) });
      onSaveState?.('saved');
    } catch (err) {
      keys.forEach((k) => failed.current.add(k));
      onSaveState?.('error');
      toast({ title: 'Perio changes not saved', description: apiError(err), variant: 'destructive' });
    }
  }, [dirty, sites, save, onSaveState, toast]);

  useEffect(() => {
    if (!dirty.size) return;
    onSaveState?.('unsaved');
    const t = setTimeout(() => void flush(), AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [dirty, flush, onSaveState]);

  const update = (tooth: number, site: PerioSite, patch: Partial<SiteRecord>) => {
    const key = siteKey(tooth, site);
    let record: SiteRecord;
    try {
      // Same rule as the server (PD 0-15, GM -10 to 15, CAL = PD + GM), so a bad value never blocks the batch.
      record = validateSite({ ...(sites.get(key) ?? blank(tooth, site)), ...patch });
    } catch (err) {
      toast({ title: 'Value not accepted', description: (err as Error).message, variant: 'destructive' });
      return;
    }
    setSites((prev) => new Map(prev).set(key, { ...(prev.get(key) ?? {}), ...record }));
    setDirty((d) => new Set(d).add(key));
  };

  const focusSeq = (index: number, m: EntryMode = mode) => {
    const target = sequence[Math.max(0, Math.min(sequence.length - 1, index))];
    if (target) inputs.current.get(`${m}:${siteKey(target.tooth, target.site)}`)?.focus();
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>, tooth: number, site: PerioSite, m: EntryMode) => {
    if (readOnly) return;
    const key = siteKey(tooth, site);
    const here = seqIndex.get(key) ?? 0;
    const run = (k: string, index: number, pend: string) => {
      const r = applyKey(m, pend, k, e.shiftKey);
      if (!r.handled) return false;
      const s = sequence[index];
      if (!s) return true;
      if (r.value !== undefined) update(s.tooth, s.site, m === 'pd' ? { probingDepth: r.value } : { gingivalMargin: r.value });
      if (r.toggle) {
        const flag: Flag = r.toggle;
        const cur = sites.get(siteKey(s.tooth, s.site)) ?? blank(s.tooth, s.site);
        update(s.tooth, s.site, { [flag]: !cur[flag] });
      }
      setPending(r.pending);
      const nextIndex = index + r.advance;
      if (r.carry) {
        run(r.carry, nextIndex, '');
        if (applyKey(m, '', r.carry).advance === 0) focusSeq(nextIndex, m);
      } else if (r.advance) {
        focusSeq(nextIndex, m);
      }
      return true;
    };
    if (run(e.key, here, pending)) e.preventDefault();
  };

  const saveTooth = async (record: ToothRecordInput) => {
    setTeeth((prev) => new Map(prev).set(record.tooth, record));
    try {
      await save.mutateAsync({ teeth: [record] });
    } catch (err) {
      toast({ title: 'Could not save the tooth', description: apiError(err), variant: 'destructive' });
    }
  };

  const toothRecord = (tooth: number): ToothRecordInput => teeth.get(tooth) ?? { tooth, missing: false, mobility: null, furcation: {} };

  const cell = (tooth: number, site: PerioSite, m: EntryMode) => {
    const key = siteKey(tooth, site);
    const s = sites.get(key);
    const value = m === 'pd' ? s?.probingDepth : s?.gingivalMargin;
    const delta = deltas?.get(key);
    const off = missing.has(tooth);
    return (
      <input
        key={`${m}:${key}`}
        ref={(el) => { if (el) inputs.current.set(`${m}:${key}`, el); else inputs.current.delete(`${m}:${key}`); }}
        value={value ?? ''}
        readOnly={readOnly || off}
        disabled={off}
        inputMode="numeric"
        onKeyDown={(e) => onKey(e, tooth, site, m)}
        onChange={(e) => {
          // Fallback for keyboards that do not send key events (some mobile browsers).
          const n = e.target.value === '' ? null : Number(e.target.value.replace(/[^\d-]/g, ''));
          if (n === null || Number.isInteger(n)) update(tooth, site, m === 'pd' ? { probingDepth: n } : { gingivalMargin: n });
        }}
        onFocus={() => { setPending(''); setToothFocus(tooth); if (mode !== m) setMode(m); }}
        aria-label={`${m === 'pd' ? 'Probing depth' : 'Gingival margin'} tooth ${tooth} ${siteLabel(tooth, site)}`}
        className={cn(
          'h-7 w-7 rounded-sm border-0 bg-transparent p-0 text-center text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-ring',
          m === 'pd' && depthTone(value, alertMm),
          m === 'pd' && delta !== undefined && delta >= 2 && 'ring-2 ring-red-500',
          m === 'pd' && delta !== undefined && delta <= -2 && 'ring-2 ring-emerald-500',
          off && 'opacity-30',
        )}
      />
    );
  };

  const side = (list: number[], s: 'buccal' | 'lingual', title: string) => (
    <>
      {(['pd', 'gm'] as const).map((m) => (
        <tr key={`${s}-${m}`}>
          <th scope="row" className="whitespace-nowrap pe-2 text-start text-xs font-normal text-muted-foreground">{title} {m === 'pd' ? 'PD' : 'GM'}</th>
          {list.map((t) => <td key={t} className="border-s px-0.5"><div className="flex justify-center">{sitesOnScreen(t, s).map((site) => cell(t, site, m))}</div></td>)}
        </tr>
      ))}
      <tr>
        <th scope="row" className="pe-2 text-start text-xs font-normal text-muted-foreground">{title} CAL</th>
        {list.map((t) => (
          <td key={t} className="border-s px-0.5">
            <div className="flex justify-center">
              {sitesOnScreen(t, s).map((site) => (
                <span key={site} className="w-7 text-center text-xs tabular-nums text-muted-foreground">{sites.get(siteKey(t, site))?.cal ?? ''}</span>
              ))}
            </div>
          </td>
        ))}
      </tr>
      <tr>
        <th scope="row" className="pe-2 text-start text-xs font-normal text-muted-foreground">{title} B/S/P</th>
        {list.map((t) => (
          <td key={t} className="border-s px-0.5">
            <div className="flex justify-center">
              {sitesOnScreen(t, s).map((site) => {
                const r = sites.get(siteKey(t, site));
                return (
                  <span key={site} className="flex w-7 justify-center gap-px" aria-label={`${siteLabel(t, site)}: ${[r?.bleeding && 'bleeding', r?.suppuration && 'suppuration', r?.plaque && 'plaque'].filter(Boolean).join(', ') || 'none'}`}>
                    <span className={cn('h-1.5 w-1.5 rounded-full', r?.bleeding ? 'bg-red-600' : 'bg-transparent')} />
                    <span className={cn('h-1.5 w-1.5 rounded-full', r?.suppuration ? 'bg-yellow-500' : 'bg-transparent')} />
                    <span className={cn('h-1.5 w-1.5 rounded-full', r?.plaque ? 'bg-sky-600' : 'bg-transparent')} />
                  </span>
                );
              })}
            </div>
          </td>
        ))}
      </tr>
    </>
  );

  const header = (list: number[]) => (
    <tr>
      <th className="w-24" />
      {list.map((t) => {
        const r = teeth.get(t);
        const furc = Object.entries(r?.furcation ?? {}).map(([k, v]) => `${k}${v}`).join(' ');
        return (
          <th key={t} className="border-s px-0.5 pb-1 text-center">
            <button type="button" onClick={() => setToothFocus(t)}
              className={cn('w-full rounded px-1 text-xs font-semibold hover:bg-muted', toothFocus === t && 'bg-primary/10 text-primary', missing.has(t) && 'text-muted-foreground line-through')}
              aria-label={`Tooth ${t} details`}>
              {t}
            </button>
            <div className="h-4 text-[10px] font-normal text-muted-foreground">
              {r?.mobility ? `M${r.mobility}` : ''}{furc ? ` F:${furc}` : ''}
            </div>
          </th>
        );
      })}
    </tr>
  );

  const focusRecord = toothFocus ? toothRecord(toothFocus) : null;
  const entrances = toothFocus ? furcationEntrances(toothFocus) : [];

  return (
    <div className="space-y-4">
      <PerioSummaryStrip summary={summary} alertMm={alertMm} />

      {!readOnly && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <ToggleGroup type="single" size="sm" variant="outline" value={mode} onValueChange={(v) => v && setMode(v as EntryMode)} aria-label="Entry mode">
            <ToggleGroupItem value="pd">Depths</ToggleGroupItem>
            <ToggleGroupItem value="gm">Margins</ToggleGroupItem>
          </ToggleGroup>
          <span className="text-xs text-muted-foreground">
            Click a cell, then type: digits move along the probing path (two digits for 10–15{mode === 'gm' ? ', “-” for negative' : ''}).
            B bleeding · S suppuration · P plaque · Backspace clears.
          </span>
          <button type="button" className="text-xs text-primary underline" onClick={() => focusSeq(0)}>Start at 18 buccal</button>
        </div>
      )}

      <div className="overflow-x-auto" dir="ltr">
        <table className="border-separate border-spacing-0 text-sm">
          <caption className="pb-1 text-start text-xs font-medium text-muted-foreground">Upper arch</caption>
          <thead>{header(UPPER_TEETH)}</thead>
          <tbody>
            {side(UPPER_TEETH, 'buccal', 'Buccal')}
            <tr><td colSpan={17} className="h-2" /></tr>
            {side(UPPER_TEETH, 'lingual', 'Palatal')}
          </tbody>
        </table>
        <table className="mt-6 border-separate border-spacing-0 text-sm">
          <caption className="pb-1 text-start text-xs font-medium text-muted-foreground">Lower arch</caption>
          <tbody>
            {side(LOWER_TEETH, 'lingual', 'Lingual')}
            <tr><td colSpan={17} className="h-2" /></tr>
            {side(LOWER_TEETH, 'buccal', 'Buccal')}
          </tbody>
          <tfoot>{header(LOWER_TEETH)}</tfoot>
        </table>
      </div>

      {focusRecord && (
        <div className="flex flex-wrap items-center gap-4 rounded-lg border p-3 text-sm">
          <span className="font-medium">Tooth {focusRecord.tooth}</span>
          <label className="flex items-center gap-2">
            <Switch checked={focusRecord.missing} disabled={readOnly} aria-label="Missing"
              onCheckedChange={(v) => void saveTooth({ ...focusRecord, missing: v })} />
            Missing
          </label>
          <div className="flex items-center gap-2">
            <Label>Mobility</Label>
            <Select value={String(focusRecord.mobility ?? 0)} disabled={readOnly || focusRecord.missing}
              onValueChange={(v) => void saveTooth({ ...focusRecord, mobility: Number(v) || null })}>
              <SelectTrigger className="h-8 w-[80px]" aria-label="Mobility"><SelectValue /></SelectTrigger>
              <SelectContent>{[0, 1, 2, 3].map((n) => <SelectItem key={n} value={String(n)}>{n === 0 ? 'None' : `${n}`}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {entrances.map((ent) => (
            <Fragment key={ent}>
              <div className="flex items-center gap-2">
                <Label>Furcation {ent}</Label>
                <Select value={String(focusRecord.furcation[ent] ?? 0)} disabled={readOnly || focusRecord.missing}
                  onValueChange={(v) => {
                    const furcation = { ...focusRecord.furcation };
                    if (v === '0') delete furcation[ent]; else furcation[ent] = Number(v);
                    void saveTooth({ ...focusRecord, furcation });
                  }}>
                  <SelectTrigger className="h-8 w-[80px]" aria-label={`Furcation ${ent}`}><SelectValue /></SelectTrigger>
                  <SelectContent>{[0, 1, 2, 3].map((n) => <SelectItem key={n} value={String(n)}>{n === 0 ? 'None' : `Grade ${n}`}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </Fragment>
          ))}
          {!entrances.length && <span className="text-xs text-muted-foreground">No furcation on this tooth</span>}
        </div>
      )}
    </div>
  );
}
