'use client';

import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { useClinicalReference, useCompleteProcedures } from '../../hooks/use-dental';
import { apiError, humanize } from '../../lib/format';
import { CHART_CODES } from '../../lib/rules/tooth-state';
import type { Numbering } from '../../lib/rules/tooth-numbering';
import type { CompletionItem, DentalProcedure, EndoCanal, MaterialUsage } from '../../types';
import { teethText } from './ClinicalEntryForms';

const RESULT_LABEL = new Map(CHART_CODES.map((c) => [c.code, c.label]));
const LOT_KINDS = new Set(['implant', 'abutment', 'bone_graft', 'membrane']);

interface Draft {
  materials: MaterialUsage[];
  canals: EndoCanal[];
  notes: string;
}

const emptyMaterial = (p: DentalProcedure): MaterialUsage => ({
  kind: p.category === 'implant' ? 'implant' : p.category === 'endodontic' ? 'endodontic' : 'restorative',
  product: '', manufacturer: '', lotNumber: '', serialNumber: '', expiryDate: '', tooth: p.teeth.length === 1 ? p.teeth[0]! : null,
});

/** Strips empty optional fields so the API sees null rather than "". */
const cleanMaterial = (m: MaterialUsage): MaterialUsage => ({
  kind: m.kind, product: m.product.trim(),
  manufacturer: m.manufacturer?.trim() || null, lotNumber: m.lotNumber?.trim() || null, serialNumber: m.serialNumber?.trim() || null,
  expiryDate: m.expiryDate || null, tooth: m.tooth ?? null, notes: m.notes?.trim() || null,
});

/**
 * Completes one or more ordered procedures together (bridge parts must be).
 * Asks for materials and lots (required where the catalogue says so) and,
 * for endodontic procedures, the canals. Completion charts the result and
 * resolves the findings it treats.
 */
export function CompleteProceduresDialog({
  patientId, procedures, numbering, open, onOpenChange,
}: {
  patientId: string;
  procedures: DentalProcedure[];
  numbering: Numbering;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { toast } = useToast();
  const { data: ref } = useClinicalReference();
  const complete = useCompleteProcedures(patientId);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});

  useEffect(() => {
    if (!open) return;
    setDrafts(Object.fromEntries(procedures.map((p) => [p.id, {
      materials: p.requiresLotCapture ? [emptyMaterial(p)] : [],
      canals: p.category === 'endodontic' && p.resultingCondition === 'root_canal' ? [{ canal: '', tooth: p.teeth[0] }] : [],
      notes: '',
    }])));
  }, [open, procedures]);

  const patch = (id: string, fn: (d: Draft) => Draft) => setDrafts((all) => ({ ...all, [id]: fn(all[id]!) }));

  const submit = async () => {
    const items: CompletionItem[] = procedures.map((p) => {
      const d = drafts[p.id]!;
      return {
        procedureId: p.id,
        materials: d.materials.filter((m) => m.product.trim()).map(cleanMaterial),
        canals: d.canals.filter((c) => c.canal).map((c) => ({
          ...c,
          workingLengthMm: c.workingLengthMm === null || c.workingLengthMm === undefined || Number.isNaN(c.workingLengthMm) ? null : c.workingLengthMm,
          masterApicalFile: c.masterApicalFile === null || c.masterApicalFile === undefined || Number.isNaN(c.masterApicalFile) ? null : c.masterApicalFile,
          obturation: c.obturation || null,
        })),
        notes: d.notes.trim() || undefined,
      };
    });
    try {
      await complete.mutateAsync(items);
      toast({ title: procedures.length === 1 ? `${procedures[0]!.code} completed` : `${procedures.length} procedures completed` });
      onOpenChange(false);
    } catch (err) {
      toast({ title: 'Could not complete', description: apiError(err), variant: 'destructive' });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Complete {procedures.length === 1 ? 'procedure' : `${procedures.length} procedures`}</DialogTitle>
          <DialogDescription>The result is added to the chart and the findings it treats are resolved.</DialogDescription>
        </DialogHeader>
        <div className="space-y-5">
          {procedures.map((p) => {
            const d = drafts[p.id];
            if (!d) return null;
            const lotNeeded = !!p.requiresLotCapture;
            return (
              <section key={p.id} className="space-y-3 rounded-lg border p-3" aria-label={`${p.code} ${p.name}`}>
                <div>
                  <p className="text-sm font-medium">{p.code} {p.name}</p>
                  <p className="text-xs text-muted-foreground">
                    Teeth {teethText(p.teeth, numbering)}{p.surfaces ? ` · ${p.surfaces}` : ''}
                    {p.resultingCondition ? ` · charts “${RESULT_LABEL.get(p.resultingCondition) ?? p.resultingCondition}”` : ' · nothing to chart'}
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>Materials{lotNeeded ? ' (lot or serial required)' : ''}</Label>
                    <Button type="button" size="sm" variant="ghost" onClick={() => patch(p.id, (x) => ({ ...x, materials: [...x.materials, emptyMaterial(p)] }))}>
                      <Plus className="me-1 h-3.5 w-3.5" />Add material
                    </Button>
                  </div>
                  {d.materials.map((m, i) => {
                    const set = (k: keyof MaterialUsage, v: unknown) =>
                      patch(p.id, (x) => ({ ...x, materials: x.materials.map((mm, j) => (j === i ? { ...mm, [k]: v } : mm)) }));
                    return (
                      <div key={i} className="grid grid-cols-2 gap-2 rounded-md bg-muted/30 p-2 sm:grid-cols-6">
                        <Select value={m.kind} onValueChange={(v) => set('kind', v)}>
                          <SelectTrigger className="h-8" aria-label="Kind"><SelectValue /></SelectTrigger>
                          <SelectContent>{(ref?.materialKinds ?? []).map((k) => <SelectItem key={k} value={k}>{humanize(k)}</SelectItem>)}</SelectContent>
                        </Select>
                        <Input className="h-8 sm:col-span-2" placeholder="Product" aria-label="Product" value={m.product} onChange={(e) => set('product', e.target.value)} />
                        <Input className="h-8" placeholder="Manufacturer" aria-label="Manufacturer" value={m.manufacturer ?? ''} onChange={(e) => set('manufacturer', e.target.value)} />
                        <Input className="h-8" placeholder={LOT_KINDS.has(m.kind) ? 'Lot (required)' : 'Lot'} aria-label="Lot number" value={m.lotNumber ?? ''} onChange={(e) => set('lotNumber', e.target.value)} />
                        <Input className="h-8" placeholder="Serial" aria-label="Serial number" value={m.serialNumber ?? ''} onChange={(e) => set('serialNumber', e.target.value)} />
                        <div className="flex items-center gap-1 sm:col-span-2">
                          <Label className="shrink-0 text-xs" htmlFor={`exp-${p.id}-${i}`}>Expiry</Label>
                          <Input id={`exp-${p.id}-${i}`} className="h-8" type="date" value={m.expiryDate ?? ''} onChange={(e) => set('expiryDate', e.target.value)} />
                        </div>
                        <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="Remove material"
                          onClick={() => patch(p.id, (x) => ({ ...x, materials: x.materials.filter((_, j) => j !== i) }))}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    );
                  })}
                </div>

                {p.category === 'endodontic' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label>Canals</Label>
                      <Button type="button" size="sm" variant="ghost" onClick={() => patch(p.id, (x) => ({ ...x, canals: [...x.canals, { canal: '', tooth: p.teeth[0] }] }))}>
                        <Plus className="me-1 h-3.5 w-3.5" />Add canal
                      </Button>
                    </div>
                    {d.canals.map((c, i) => {
                      const set = (k: keyof EndoCanal, v: unknown) =>
                        patch(p.id, (x) => ({ ...x, canals: x.canals.map((cc, j) => (j === i ? { ...cc, [k]: v } : cc)) }));
                      return (
                        <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                          <Select value={c.canal} onValueChange={(v) => set('canal', v)}>
                            <SelectTrigger className="h-8" aria-label="Canal"><SelectValue placeholder="Canal" /></SelectTrigger>
                            <SelectContent>{(ref?.canals ?? []).map((k) => <SelectItem key={k} value={k}>{k}</SelectItem>)}</SelectContent>
                          </Select>
                          <Input className="h-8" type="number" step="0.5" min={5} max={40} placeholder="WL mm" aria-label="Working length (mm)"
                            value={c.workingLengthMm ?? ''} onChange={(e) => set('workingLengthMm', e.target.value === '' ? null : Number(e.target.value))} />
                          <Input className="h-8" type="number" min={6} max={140} placeholder="MAF size" aria-label="Master apical file size"
                            value={c.masterApicalFile ?? ''} onChange={(e) => set('masterApicalFile', e.target.value === '' ? null : Number(e.target.value))} />
                          <Select value={c.obturation ?? ''} onValueChange={(v) => set('obturation', v)}>
                            <SelectTrigger className="h-8" aria-label="Obturation"><SelectValue placeholder="Obturation" /></SelectTrigger>
                            <SelectContent>{(ref?.obturationMethods ?? []).map((k) => <SelectItem key={k} value={k}>{humanize(k)}</SelectItem>)}</SelectContent>
                          </Select>
                          <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="Remove canal"
                            onClick={() => patch(p.id, (x) => ({ ...x, canals: x.canals.filter((_, j) => j !== i) }))}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <Textarea rows={2} placeholder="Completion notes (optional)" aria-label="Completion notes" value={d.notes}
                  onChange={(e) => patch(p.id, (x) => ({ ...x, notes: e.target.value }))} />
              </section>
            );
          })}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => void submit()} disabled={complete.isPending}>Complete</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
