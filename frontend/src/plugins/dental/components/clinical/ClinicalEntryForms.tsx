'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { cn } from '@/lib/utils';
import { useAddDiagnosis, useAddProcedure, useClinicalReference, useDentalCatalog } from '../../hooks/use-dental';
import { apiError, formatMinor, humanize } from '../../lib/format';
import type { ToothScope } from '../../lib/rules/catalog';
import { quadrantNumber, validateProcedureSite } from '../../lib/rules/procedures';
import { validSurfaces } from '../../lib/rules/surfaces';
import { formatTooth, isMaxillary, type Numbering } from '../../lib/rules/tooth-numbering';
import type { CatalogItem, DentalDiagnosis, DentalDiagnosisCode } from '../../types';

const GROUP_LABEL: Record<string, string> = {
  caries: 'Caries', hard_tissue: 'Hard tissue', pulp_periapical: 'Pulp and periapical', periodontal: 'Periodontal',
  eruption: 'Eruption', occlusion: 'Occlusion and TMJ', oral_surgery: 'Oral surgery', mucosa: 'Oral mucosa', other: 'Other',
};

export const teethText = (teeth: number[], numbering: Numbering) =>
  teeth.length ? teeth.map((t) => formatTooth(t, numbering)).join(', ') : 'none';

interface FormProps {
  patientId: string;
  encounterId: string;
  /** Teeth picked on the odontogram (FDI). */
  teeth: number[];
  numbering: Numbering;
  onSaved: () => void;
}

/** Records a diagnosis on the picked teeth (or the whole mouth when none are picked). */
export function AddDiagnosisForm({ patientId, encounterId, teeth, numbering, onSaved }: FormProps) {
  const { toast } = useToast();
  const { data: ref } = useClinicalReference();
  const add = useAddDiagnosis(patientId);
  const [code, setCode] = useState('');
  const [type, setType] = useState<'primary' | 'secondary'>('primary');
  const [notes, setNotes] = useState('');
  const groups = useMemo(() => {
    const m = new Map<string, DentalDiagnosisCode[]>();
    for (const d of ref?.diagnoses ?? []) m.set(d.group, [...(m.get(d.group) ?? []), d]);
    return [...m.entries()];
  }, [ref]);

  const submit = async () => {
    try {
      await add.mutateAsync({ encounterId, icdCode: code, diagnosisType: type, teeth, notes: notes.trim() || undefined });
      toast({ title: 'Diagnosis recorded' });
      setCode(''); setNotes('');
      onSaved();
    } catch (err) {
      toast({ title: 'Could not record the diagnosis', description: apiError(err), variant: 'destructive' });
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">Teeth: {teeth.length ? teethText(teeth, numbering) : 'none picked (whole mouth)'}</p>
      <div className="space-y-1">
        <Label htmlFor="dx-code">Diagnosis</Label>
        <Select value={code} onValueChange={setCode}>
          <SelectTrigger id="dx-code"><SelectValue placeholder="Choose a diagnosis…" /></SelectTrigger>
          <SelectContent className="max-h-80">
            {groups.map(([g, list]) => (
              <SelectGroup key={g}>
                <SelectLabel>{GROUP_LABEL[g] ?? humanize(g)}</SelectLabel>
                {list.map((d) => <SelectItem key={d.code} value={d.code}>{d.code} · {d.label}</SelectItem>)}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="dx-type">Type</Label>
        <Select value={type} onValueChange={(v) => setType(v as typeof type)}>
          <SelectTrigger id="dx-type" className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="primary">Primary</SelectItem>
            <SelectItem value="secondary">Secondary</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <Textarea placeholder="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} aria-label="Diagnosis notes" />
      <Button size="sm" onClick={() => void submit()} disabled={!code || add.isPending}><Plus className="me-1 h-4 w-4" />Add diagnosis</Button>
    </div>
  );
}

export interface PickedProcedure {
  item: CatalogItem;
  site: { teeth: number[]; surfaces?: string; quadrant?: number; arch?: 'upper' | 'lower' };
  diagnosisId?: string;
  notes?: string;
}

/**
 * Catalogue search plus the site fields the chosen procedure needs (surfaces,
 * quadrant, arch) for the picked teeth, checked as the API checks them.
 * `extra` renders more fields above the submit button; `onSubmit` resolves
 * true to clear the form.
 */
export function ProcedurePicker({
  teeth, numbering, diagnoses, submitLabel, pending, extra, onSubmit, idPrefix = 'proc',
}: {
  teeth: number[];
  numbering: Numbering;
  diagnoses: DentalDiagnosis[];
  submitLabel: string;
  pending: boolean;
  extra?: ReactNode;
  onSubmit: (p: PickedProcedure) => Promise<boolean>;
  idPrefix?: string;
}) {
  const [search, setSearch] = useState('');
  const debounced = useDebouncedValue(search, 250);
  const { data: catalog } = useDentalCatalog({ search: debounced || undefined, limit: 30 });
  const [item, setItem] = useState<CatalogItem | null>(null);
  const [surfaces, setSurfaces] = useState('');
  const [quadrant, setQuadrant] = useState<string>('');
  const [arch, setArch] = useState<string>('');
  const [diagnosisId, setDiagnosisId] = useState('none');
  const [notes, setNotes] = useState('');

  const scope = item?.toothScope as ToothScope | undefined;
  const effectiveTeeth = scope === 'mouth' ? [] : teeth;
  const siteInput = {
    teeth: effectiveTeeth,
    surfaces,
    quadrant: scope === 'quadrant' ? (quadrant ? Number(quadrant) : teeth[0] ? quadrantNumber(teeth[0]) : undefined) : undefined,
    arch: scope === 'arch' ? (arch || (teeth[0] ? (isMaxillary(teeth[0]) ? 'upper' : 'lower') : undefined)) : undefined,
  };
  let siteError: string | null = null;
  if (item) {
    try {
      validateProcedureSite({ toothScope: item.toothScope as ToothScope, requiresSurfaces: item.requiresSurfaces, resultingCondition: item.resultingCondition, name: item.name }, siteInput);
    } catch (e) {
      siteError = (e as Error).message;
    }
  }
  const oneTooth = (scope === 'surface' || scope === 'tooth') && teeth.length === 1 ? teeth[0]! : null;
  const toggleSurface = (s: string) => setSurfaces((cur) => (cur.includes(s) ? cur.replace(s, '') : cur + s));

  const submit = async () => {
    if (!item) return;
    const done = await onSubmit({
      item,
      site: { teeth: effectiveTeeth, surfaces: surfaces || undefined, quadrant: siteInput.quadrant, arch: siteInput.arch as 'upper' | 'lower' | undefined },
      diagnosisId: diagnosisId === 'none' ? undefined : diagnosisId,
      notes: notes.trim() || undefined,
    });
    if (done) { setItem(null); setSurfaces(''); setNotes(''); setDiagnosisId('none'); }
  };

  const linkable = diagnoses.filter((d) => d.status === 'active');

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">Teeth: {teeth.length ? teethText(teeth, numbering) : 'none picked'}</p>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-search`}>Procedure</Label>
        <Input id={`${idPrefix}-search`} placeholder="Search code or name, e.g. composite or D-2392" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="max-h-48 overflow-y-auto rounded-md border" role="listbox" aria-label="Procedures">
          {(catalog?.data ?? []).map((c) => (
            <button
              key={c.id} type="button" role="option" aria-selected={item?.id === c.id}
              onClick={() => { setItem(c); setSurfaces(''); }}
              className={cn('flex w-full items-center justify-between gap-2 px-2 py-1.5 text-start text-sm hover:bg-muted', item?.id === c.id && 'bg-primary/10')}
            >
              <span><span className="font-mono text-xs">{c.code}</span> {c.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{humanize(c.toothScope)} · {formatMinor(c.listPriceMinor, c.currency)}</span>
            </button>
          ))}
          {catalog && !catalog.data.length && <p className="p-2 text-xs text-muted-foreground">No matching procedure</p>}
        </div>
      </div>

      {item && (
        <div className="space-y-3 rounded-md border bg-muted/30 p-3">
          <p className="text-sm font-medium">{item.code} {item.name}</p>
          {oneTooth !== null && (item.requiresSurfaces || scope === 'surface') && (
            <div className="space-y-1">
              <Label>Surfaces</Label>
              <div className="flex gap-1" role="group" aria-label="Surfaces">
                {validSurfaces(oneTooth).map((s) => (
                  <Button key={s} type="button" size="sm" variant={surfaces.includes(s) ? 'default' : 'outline'} className="h-8 w-8 p-0"
                    aria-pressed={surfaces.includes(s)} onClick={() => toggleSurface(s)}>{s}</Button>
                ))}
              </div>
            </div>
          )}
          {scope === 'quadrant' && (
            <Select value={quadrant || String(siteInput.quadrant ?? '')} onValueChange={setQuadrant}>
              <SelectTrigger className="w-48" aria-label="Quadrant"><SelectValue placeholder="Quadrant" /></SelectTrigger>
              <SelectContent>{[1, 2, 3, 4].map((q) => <SelectItem key={q} value={String(q)}>Quadrant {q}</SelectItem>)}</SelectContent>
            </Select>
          )}
          {scope === 'arch' && (
            <Select value={arch || String(siteInput.arch ?? '')} onValueChange={setArch}>
              <SelectTrigger className="w-48" aria-label="Arch"><SelectValue placeholder="Arch" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="upper">Upper arch</SelectItem>
                <SelectItem value="lower">Lower arch</SelectItem>
              </SelectContent>
            </Select>
          )}
          {scope === 'mouth' && teeth.length > 0 && <p className="text-xs text-muted-foreground">Whole-mouth procedure: the picked teeth are ignored.</p>}
          {linkable.length > 0 && (
            <Select value={diagnosisId} onValueChange={setDiagnosisId}>
              <SelectTrigger aria-label="For diagnosis"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No linked diagnosis</SelectItem>
                {linkable.map((d) => (
                  <SelectItem key={d.id} value={d.id}>For {d.icdCode} {d.label}{d.teeth.length ? ` (${teethText(d.teeth, numbering)})` : ''}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {extra}
          <Textarea placeholder="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} aria-label={`${submitLabel} notes`} />
          {siteError && <p className="text-xs text-destructive" role="alert">{siteError}</p>}
          <Button size="sm" onClick={() => void submit()} disabled={!!siteError || pending}><Plus className="me-1 h-4 w-4" />{submitLabel}</Button>
        </div>
      )}
    </div>
  );
}

/** Orders a procedure from the catalogue on the picked teeth, in the encounter. */
export function AddProcedureForm({
  patientId, encounterId, teeth, numbering, onSaved, diagnoses,
}: FormProps & { diagnoses: DentalDiagnosis[] }) {
  const { toast } = useToast();
  const add = useAddProcedure(patientId);
  return (
    <ProcedurePicker
      teeth={teeth} numbering={numbering} diagnoses={diagnoses} submitLabel="Order procedure" pending={add.isPending}
      onSubmit={async ({ item, site, diagnosisId, notes }) => {
        try {
          await add.mutateAsync({ encounterId, catalogId: item.id, ...site, diagnosisId, notes });
          toast({ title: `${item.code} ordered` });
          onSaved();
          return true;
        } catch (err) {
          toast({ title: 'Could not order the procedure', description: apiError(err), variant: 'destructive' });
          return false;
        }
      }}
    />
  );
}
