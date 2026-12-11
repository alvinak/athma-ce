'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { useLabReference, useLabVendors, useProcedures, useSaveLabCase } from '../../hooks/use-dental';
import { apiError, humanize } from '../../lib/format';
import { validateLabFields } from '../../lib/rules/lab';
import type { Numbering } from '../../lib/rules/tooth-numbering';
import type { LabCase, LabCaseInput } from '../../types';
import { siteLabel } from '../clinical/ClinicalRecords';
import { ToothPicker } from '../odontogram/ToothPicker';
import { minorToText, parseMoney } from '../plans/plan-style';

const NONE = '__none__';

/**
 * Creates a lab case (optionally for one of the patient's procedures, whose
 * teeth and encounter it takes) or edits a draft one.
 */
export function LabCaseDialog({ patientId, numbering, open, onOpenChange, existing }: {
  patientId: string;
  numbering: Numbering;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existing?: LabCase | null;
}) {
  const { toast } = useToast();
  const { data: ref } = useLabReference();
  const { data: vendors = [] } = useLabVendors();
  const { data: procedures = [] } = useProcedures(patientId);
  const save = useSaveLabCase(patientId);
  const [vendorId, setVendorId] = useState('');
  const [procedureId, setProcedureId] = useState(NONE);
  const [workType, setWorkType] = useState('crown');
  const [teeth, setTeeth] = useState<number[]>([]);
  const [shade, setShade] = useState(NONE);
  const [material, setMaterial] = useState(NONE);
  const [dueDate, setDueDate] = useState('');
  const [fee, setFee] = useState('');
  const [instructions, setInstructions] = useState('');

  useEffect(() => {
    if (!open) return;
    setVendorId(existing?.vendorId ?? '');
    setProcedureId(existing?.procedureId ?? NONE);
    setWorkType(existing?.workType ?? 'crown');
    setTeeth(existing?.teeth ?? []);
    setShade(existing?.shade ?? NONE);
    setMaterial(existing?.material ?? NONE);
    setDueDate(existing?.dueDate ?? '');
    setFee(minorToText(existing?.labFeeMinor || null));
    setInstructions(existing?.instructions ?? '');
  }, [open, existing]);

  // Procedures that need lab work first, then the rest; cancelled ones are left out.
  const options = useMemo(() => procedures.filter((p) => p.status !== 'cancelled')
    .sort((a, b) => Number(!!b.requiresLab) - Number(!!a.requiresLab)), [procedures]);
  const procedure = options.find((p) => p.id === procedureId);

  const pickProcedure = (id: string) => {
    setProcedureId(id);
    const p = procedures.find((x) => x.id === id);
    if (p && !existing) setTeeth(p.teeth);
  };

  const feeMinor = parseMoney(fee);
  const body: LabCaseInput = {
    vendorId: vendorId || undefined,
    workType,
    teeth,
    shade: shade === NONE ? null : shade,
    material: material === NONE ? null : material,
    instructions: instructions.trim() || null,
    dueDate: dueDate || null,
    labFeeMinor: feeMinor === 'invalid' ? undefined : feeMinor ?? 0,
    ...(!existing && procedureId !== NONE ? { procedureId } : {}),
  };
  const problem = (() => {
    if (!vendorId) return 'Choose the lab';
    if (feeMinor === 'invalid') return 'The lab fee is a number with at most 2 decimals';
    try { validateLabFields(body as Record<string, unknown>, false); return null; } catch (err) { return (err as Error).message; }
  })();

  const submit = async () => {
    try {
      const c = await save.mutateAsync({ id: existing?.id, body });
      toast({ title: existing ? `${c.caseNumber} saved` : `Lab case ${c.caseNumber} created` });
      onOpenChange(false);
    } catch (err) {
      toast({ title: 'Lab case not saved', description: apiError(err), variant: 'destructive' });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{existing ? `Edit ${existing.caseNumber}` : 'New lab case'}</DialogTitle>
          <DialogDescription>Work sent to a dental laboratory. A case can be edited until it is sent.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Lab</Label>
              <Select value={vendorId} onValueChange={setVendorId}>
                <SelectTrigger aria-label="Lab"><SelectValue placeholder="Choose the lab" /></SelectTrigger>
                <SelectContent>
                  {vendors.map((v) => <SelectItem key={v.id} value={v.id}>{v.name} ({v.turnaroundDays} days)</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {!existing && (
              <div className="space-y-1">
                <Label>For procedure</Label>
                <Select value={procedureId} onValueChange={pickProcedure}>
                  <SelectTrigger aria-label="For procedure"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>None</SelectItem>
                    {options.map((p) => (
                      <SelectItem key={p.id} value={p.id}>{p.code} {p.name} · {siteLabel(p, numbering)}{p.requiresLab ? ' · needs lab' : ''}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {procedure && <p className="text-xs text-muted-foreground">The case is linked to this procedure&apos;s encounter.</p>}
              </div>
            )}
            <div className="space-y-1">
              <Label>Work</Label>
              <Select value={workType} onValueChange={setWorkType}>
                <SelectTrigger aria-label="Work type"><SelectValue /></SelectTrigger>
                <SelectContent>{(ref?.workTypes ?? []).map((w) => <SelectItem key={w} value={w}>{humanize(w)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label>Material</Label>
                <Select value={material} onValueChange={setMaterial}>
                  <SelectTrigger aria-label="Material"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Not set</SelectItem>
                    {(ref?.materials ?? []).map((m) => <SelectItem key={m} value={m}>{m === 'pfm' ? 'PFM' : humanize(m)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Shade</Label>
                <Select value={shade} onValueChange={setShade}>
                  <SelectTrigger aria-label="Shade"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Not set</SelectItem>
                    {(ref?.shades ?? []).map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="lab-due">Due back</Label>
              <Input id="lab-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              <p className="text-xs text-muted-foreground">Left empty, sending sets it from the lab&apos;s turnaround.</p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="lab-fee">Lab fee</Label>
              <Input id="lab-fee" inputMode="decimal" placeholder="0.00" value={fee} onChange={(e) => setFee(e.target.value)} />
              <p className="text-xs text-muted-foreground">Charged to the patient when the work is received.</p>
            </div>
          </div>
          <div className="space-y-1">
            <Label>Teeth</Label>
            <ToothPicker patientId={patientId} picked={teeth} onChange={setTeeth} numbering={numbering} />
          </div>
          <Textarea aria-label="Instructions to the lab" placeholder="Instructions to the lab" value={instructions} onChange={(e) => setInstructions(e.target.value)} />
        </div>
        <DialogFooter className="items-center gap-2">
          {problem && <p className="me-auto text-sm text-destructive">{problem}</p>}
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!!problem || save.isPending} onClick={() => void submit()}>{existing ? 'Save' : 'Create case'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
