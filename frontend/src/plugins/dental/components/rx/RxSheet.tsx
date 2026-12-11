'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useIssueRx, useMedicationSearch, useRxCheck, useRxReference } from '../../hooks/use-dental';
import { apiError, humanize, LANGUAGE_NAMES } from '../../lib/format';
import { validateRxItems, RX_ROUTES } from '../../lib/rules/rx-safety';
import type { RxIssueDetail, RxLine, RxMedication, RxWarning } from '../../types';
import { StaffPicker, type PickedStaff } from '../StaffPicker';

type Line = RxLine & { key: number };

let nextKey = 1;
const blankLine = (): Line => ({ key: nextKey++, drugName: '', dosage: '', route: 'oral', frequency: '' });

/** A medication master row as a prescription line, with its defaults. */
function fromMedication(m: RxMedication): Line {
  const route = (m.route ?? '').toLowerCase();
  return {
    key: nextKey++,
    medicationId: m.id,
    drugName: [m.medicationName, m.strength && !m.medicationName.includes(m.strength) ? m.strength : null].filter(Boolean).join(' '),
    genericName: m.genericName,
    dosage: m.strength ?? '',
    route: (RX_ROUTES as readonly string[]).includes(route) ? route : 'oral',
    frequency: m.defaultFrequency ?? '',
    duration: m.defaultDuration ?? '',
  };
}

const SEVERITY_CLASS: Record<RxWarning['severity'], string> = {
  high: 'border-destructive/50 bg-destructive/5',
  moderate: 'border-amber-400/60 bg-amber-50 dark:bg-amber-950/30',
};

/**
 * Writes a dental prescription in an encounter: start from a template or
 * search the medication master, review the safety warnings (each one must be
 * ticked as considered), pick patient instructions and their language, and
 * issue. The drugs go to core prescriptions, so the pharmacy sees them.
 */
export function RxSheet({ patientId, encounterId, open, onOpenChange, onIssued }: {
  patientId: string;
  encounterId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onIssued: (issue: RxIssueDetail) => void;
}) {
  const { toast } = useToast();
  const { data: ref } = useRxReference();
  const issue = useIssueRx(patientId, encounterId);
  const [lines, setLines] = useState<Line[]>([]);
  const [templateCode, setTemplateCode] = useState<string>('');
  const [instructionCodes, setInstructionCodes] = useState<string[]>([]);
  const [language, setLanguage] = useState('en');
  const [prescriber, setPrescriber] = useState<PickedStaff | null>(null);
  const [notes, setNotes] = useState('');
  const [acknowledged, setAcknowledged] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const meds = useMedicationSearch(useDebouncedValue(search, 250));
  const checkedLines = useDebouncedValue(lines, 400);
  const check = useRxCheck(patientId, checkedLines);
  const checking = check.isFetching || checkedLines !== lines;
  const [serverWarnings, setServerWarnings] = useState<RxWarning[]>([]);

  const warnings = useMemo(() => {
    const byKey = new Map<string, RxWarning>();
    for (const w of [...(check.data?.warnings ?? []), ...serverWarnings]) byKey.set(w.key, w);
    return [...byKey.values()];
  }, [check.data, serverWarnings]);
  const open_ = warnings.filter((w) => !acknowledged.has(w.key));

  const invalid = useMemo(() => {
    try { validateRxItems(lines); return null; } catch (err) { return (err as Error).message; }
  }, [lines]);

  const reset = () => {
    setLines([]); setTemplateCode(''); setInstructionCodes([]); setLanguage('en'); setPrescriber(null);
    setNotes(''); setAcknowledged(new Set()); setSearch(''); setServerWarnings([]);
  };

  const applyTemplate = (code: string) => {
    const t = ref?.templates.find((x) => x.code === code);
    if (!t) return;
    setTemplateCode(code);
    setLines(t.items.map(({ medicationCode: _code, ...i }) => ({ ...i, key: nextKey++ })));
    setInstructionCodes(t.instructionCodes);
  };

  const setLine = (key: number, patch: Partial<RxLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const submit = async () => {
    try {
      const result = await issue.mutateAsync({
        items: lines.map(({ key: _k, ...l }) => l),
        templateCode: templateCode || undefined,
        instructionCodes,
        language,
        prescriberStaffId: prescriber?.id,
        prescriberName: prescriber?.name,
        notes: notes.trim() || undefined,
        acknowledgedWarnings: [...acknowledged],
      });
      toast({ title: `Prescription ${result.prescriptionNumber ?? ''} issued` });
      reset();
      onIssued(result);
    } catch (err) {
      // The server re-checks; warnings it found that the sheet had not shown come back here.
      const extra = (err as { response?: { data?: { warnings?: RxWarning[] } } })?.response?.data?.warnings;
      if (extra?.length) setServerWarnings(extra);
      toast({ title: 'Prescription not issued', description: apiError(err), variant: 'destructive' });
    }
  };

  const ctx = check.data?.context;
  const instructionLang = (code: string) => ref?.instructions.find((i) => i.code === code)?.languages ?? [];

  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-3xl">
        <SheetHeader>
          <SheetTitle>New prescription</SheetTitle>
          <SheetDescription>Issued to the pharmacy as a core prescription for this encounter.</SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Template</Label>
              <Select value={templateCode} onValueChange={applyTemplate}>
                <SelectTrigger aria-label="Prescription template"><SelectValue placeholder="Start from a template" /></SelectTrigger>
                <SelectContent>
                  {(ref?.templates ?? []).map((t) => (
                    <SelectItem key={t.code} value={t.code}>{t.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {templateCode && <p className="text-xs text-muted-foreground">{ref?.templates.find((t) => t.code === templateCode)?.indication}</p>}
            </div>
            <div className="space-y-1">
              <Label htmlFor="rx-med-search">Add a drug</Label>
              <Input id="rx-med-search" placeholder="Search medicines (2+ letters)" value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" />
              {search.trim().length >= 2 && (
                <ul className="max-h-48 overflow-y-auto rounded-md border text-sm" role="listbox" aria-label="Medicines">
                  {meds.isLoading && <li className="px-3 py-2 text-muted-foreground">Searching…</li>}
                  {meds.data?.length === 0 && <li className="px-3 py-2 text-muted-foreground">No match</li>}
                  {meds.data?.map((m) => (
                    <li key={m.id}>
                      <button type="button" role="option" aria-selected={false} className="w-full px-3 py-2 text-start hover:bg-muted"
                        onClick={() => { setLines((ls) => [...ls, fromMedication(m)]); setSearch(''); }}>
                        {m.medicationName}{m.strength ? ` ${m.strength}` : ''}
                        <span className="ms-2 text-xs text-muted-foreground">{[m.genericName, m.dosageForm, m.code].filter(Boolean).join(' · ')}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <Button type="button" variant="link" size="sm" className="h-auto px-0" onClick={() => setLines((ls) => [...ls, blankLine()])}>
                <Plus className="me-1 h-3.5 w-3.5" aria-hidden />Drug not in the list
              </Button>
            </div>
          </div>

          <section aria-label="Drugs" className="space-y-3">
            {lines.length === 0 && <p className="text-sm text-muted-foreground">No drugs yet.</p>}
            {lines.map((l, i) => (
              <fieldset key={l.key} className="space-y-2 rounded-md border p-3">
                <legend className="px-1 text-xs text-muted-foreground">Drug {i + 1}</legend>
                <div className="flex items-start gap-2">
                  <div className="flex-1 space-y-1">
                    <Input aria-label={`Drug ${i + 1} name`} value={l.drugName} readOnly={!!l.medicationId}
                      onChange={(e) => setLine(l.key, { drugName: e.target.value })} placeholder="Drug name and strength" />
                    {l.genericName && <p className="text-xs text-muted-foreground">{l.genericName}</p>}
                  </div>
                  <Button type="button" variant="ghost" size="icon" aria-label={`Remove drug ${i + 1}`}
                    onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <Input aria-label={`Drug ${i + 1} dose`} placeholder="Dose" value={l.dosage} onChange={(e) => setLine(l.key, { dosage: e.target.value })} />
                  <Select value={l.route} onValueChange={(v) => setLine(l.key, { route: v })}>
                    <SelectTrigger aria-label={`Drug ${i + 1} route`}><SelectValue /></SelectTrigger>
                    <SelectContent>{(ref?.routes ?? RX_ROUTES).map((r) => <SelectItem key={r} value={r}>{humanize(r)}</SelectItem>)}</SelectContent>
                  </Select>
                  <Input aria-label={`Drug ${i + 1} frequency`} placeholder="Frequency" value={l.frequency} onChange={(e) => setLine(l.key, { frequency: e.target.value })} />
                  <Input aria-label={`Drug ${i + 1} duration`} placeholder="Duration" value={l.duration ?? ''} onChange={(e) => setLine(l.key, { duration: e.target.value })} />
                  <Input aria-label={`Drug ${i + 1} quantity`} placeholder="Quantity" value={l.quantity ?? ''} onChange={(e) => setLine(l.key, { quantity: e.target.value })} />
                  <Input aria-label={`Drug ${i + 1} directions`} placeholder="Directions (e.g. after food)" value={l.instructions ?? ''}
                    onChange={(e) => setLine(l.key, { instructions: e.target.value })} />
                </div>
              </fieldset>
            ))}
          </section>

          {lines.length > 0 && (
            <section aria-labelledby="rx-safety" className="space-y-2">
              <h4 id="rx-safety" className="text-sm font-semibold">Safety check</h4>
              {check.isFetching && !check.data && <p className="text-sm text-muted-foreground">Checking…</p>}
              {check.error && <p className="text-sm text-destructive">Could not run the check: {apiError(check.error)}</p>}
              {check.data && warnings.length === 0 && <p className="text-sm text-muted-foreground">No warnings found.</p>}
              {warnings.map((w) => (
                <label key={w.key} className={`flex items-start gap-2 rounded-md border p-2 text-sm ${SEVERITY_CLASS[w.severity]}`}>
                  <Checkbox checked={acknowledged.has(w.key)} aria-label={`Considered: ${w.drug}: ${w.message}`}
                    onChange={(e) => { const on = e.target.checked; setAcknowledged((s) => { const n = new Set(s); if (on) n.add(w.key); else n.delete(w.key); return n; }); }} />
                  <span>
                    <AlertTriangle className={`me-1 inline h-3.5 w-3.5 ${w.severity === 'high' ? 'text-destructive' : 'text-amber-600'}`} aria-hidden />
                    <span className="font-medium">{w.severity === 'high' ? 'High' : 'Moderate'} · {w.drug}:</span> {w.message}
                  </span>
                </label>
              ))}
              {ctx && (
                <p className="text-xs text-muted-foreground">
                  Checked against dental alerts ({ctx.alerts.length ? ctx.alerts.map(humanize).join(', ') : 'none'}), recorded allergies
                  ({ctx.allergies.length ? ctx.allergies.join(', ') : 'none'}) and current medicines ({ctx.currentMedications.length ? ctx.currentMedications.join(', ') : 'none'}).
                  Allergies are free text in the record, so this check is advisory: confirm with the patient.
                </p>
              )}
            </section>
          )}

          <section aria-labelledby="rx-instructions" className="space-y-2">
            <h4 id="rx-instructions" className="text-sm font-semibold">Patient instructions</h4>
            <div className="grid gap-1 sm:grid-cols-2">
              {(ref?.instructions ?? []).map((i) => (
                <label key={i.code} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={instructionCodes.includes(i.code)} aria-label={i.title}
                    onChange={(e) => { const on = e.target.checked; setInstructionCodes((c) => (on ? [...c, i.code] : c.filter((x) => x !== i.code))); }} />
                  {i.title}
                </label>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Language of the printed sheet</Label>
                <Select value={language} onValueChange={setLanguage}>
                  <SelectTrigger aria-label="Language"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(ref?.languages ?? ['en']).map((l) => <SelectItem key={l} value={l}>{LANGUAGE_NAMES[l] ?? l}</SelectItem>)}
                  </SelectContent>
                </Select>
                {instructionCodes.some((c) => !instructionLang(c).includes(language)) && (
                  <p className="text-xs text-muted-foreground">Some instructions are not written in {LANGUAGE_NAMES[language]}; they print in English.</p>
                )}
              </div>
              <div className="space-y-1">
                <Label htmlFor="rx-prescriber">Prescriber</Label>
                <StaffPicker id="rx-prescriber" value={prescriber} onChange={setPrescriber} placeholder="Default: the encounter's clinician" />
              </div>
            </div>
            <Textarea aria-label="Notes" placeholder="Notes for the pharmacy (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </section>
        </div>

        <SheetFooter className="mt-6 flex-col items-stretch gap-2 sm:flex-col">
          {lines.length > 0 && invalid && <p className="text-sm text-destructive">{invalid}</p>}
          {open_.length > 0 && <p className="text-sm text-destructive">Tick {open_.length} warning{open_.length === 1 ? '' : 's'} as considered before issuing.</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button disabled={!!invalid || open_.length > 0 || issue.isPending || checking} onClick={() => void submit()}>
              {issue.isPending ? 'Issuing…' : 'Issue prescription'}
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
