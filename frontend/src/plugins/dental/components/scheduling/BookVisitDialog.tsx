'use client';

import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { usePatients } from '@/modules/clinical/hooks/use-patients';
import { useDentalCatalog, usePlan, usePlans } from '../../hooks/use-dental';
import { useBookVisit, useChairs, useSlots } from '../../hooks/use-scheduling';
import { apiError } from '../../lib/format';
import { VISIT_TYPES, zonedParts, type VisitType } from '../../lib/rules/scheduling';
import type { SlotsQuery } from '../../types';
import { StaffPicker, type PickedStaff } from '../StaffPicker';
import { dateTimeIn, VISIT_TYPE_LABEL } from './schedule-style';
import { SlotPicker, type PickedSlot } from './SlotPicker';

export interface PickedPatient { id: string; name: string; mrn?: string }

export interface BookDefaults {
  date?: string;
  chairId?: string;
  /** With `holdId`: book straight into the hold at this time. */
  startTime?: string;
  holdId?: string;
  recallId?: string;
  waitlistEntryId?: string;
  procedureCodes?: string[];
  visitType?: VisitType;
  dentist?: PickedStaff | null;
  /** Facility timezone, for showing a fixed time. */
  timezone?: string;
}

const OPEN_PLAN_STATUSES = ['approved', 'presented', 'accepted', 'partially_accepted', 'in_progress'];
const BOOKABLE_ITEM_STATUSES = ['accepted', 'ordered', 'deferred', 'proposed'];
const today = () => zonedParts(Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone).date;

/** Books a dental visit: who, what for, with whom, then a free time on a chair. */
export function BookVisitDialog({ open, onOpenChange, patient, defaults, onBooked }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patient?: PickedPatient | null;
  defaults?: BookDefaults;
  onBooked?: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{defaults?.holdId ? 'Book into emergency hold' : 'Book dental visit'}</DialogTitle>
          <DialogDescription>The visit length comes from the procedures; chair set-up and cleanup are kept free around it.</DialogDescription>
        </DialogHeader>
        {open && <BookForm patient={patient ?? null} defaults={defaults ?? {}} onDone={() => { onOpenChange(false); onBooked?.(); }} />}
      </DialogContent>
    </Dialog>
  );
}

function BookForm({ patient: fixedPatient, defaults, onDone }: { patient: PickedPatient | null; defaults: BookDefaults; onDone: () => void }) {
  const { toast } = useToast();
  const [patient, setPatient] = useState<PickedPatient | null>(fixedPatient);
  const [visitType, setVisitType] = useState<VisitType>(defaults.visitType ?? (defaults.holdId ? 'dental_emergency' : 'dental_visit'));
  const [dentist, setDentist] = useState<PickedStaff | null>(defaults.dentist ?? null);
  const [assistant, setAssistant] = useState<PickedStaff | null>(null);
  const [chairId, setChairId] = useState(defaults.chairId ?? 'any');
  const [date, setDate] = useState(defaults.date ?? today());
  const [codes, setCodes] = useState<string[]>(defaults.procedureCodes ?? []);
  const [planItemIds, setPlanItemIds] = useState<string[]>([]);
  const [duration, setDuration] = useState('');
  const [notes, setNotes] = useState('');
  const fixedSlot = defaults.holdId && defaults.startTime && defaults.chairId ? { chairId: defaults.chairId, start: defaults.startTime } : null;
  const [slot, setSlot] = useState<PickedSlot | null>(fixedSlot);
  const hasFixedSlot = !!fixedSlot;
  const { data: chairs = [] } = useChairs();
  const book = useBookVisit();

  const durationMinutes = duration ? Number(duration) : undefined;
  const query = useMemo<SlotsQuery | null>(() => (dentist && date && !hasFixedSlot ? {
    date, dentistId: dentist.id, chairId: chairId === 'any' ? undefined : chairId, patientId: patient?.id,
    procedureCodes: codes, planItemIds, durationMinutes,
  } : null), [dentist, date, chairId, patient?.id, codes, planItemIds, durationMinutes, hasFixedSlot]);
  const slots = useSlots(query);

  const submit = () => {
    if (!patient || !dentist || !slot) return;
    book.mutate({
      patientId: patient.id, chairId: slot.chairId, dentistId: dentist.id, assistantId: assistant?.id, assistantName: assistant?.name,
      startTime: slot.start, procedureCodes: codes, planItemIds, durationMinutes, visitType, notes: notes.trim() || undefined,
      holdId: defaults.holdId, recallId: defaults.recallId, waitlistEntryId: defaults.waitlistEntryId,
    }, {
      onSuccess: (v) => {
        toast({ title: 'Visit booked', description: `${patient.name}, ${v.chairName ?? 'chair'}, ${dateTimeIn(v.startTime, slots.data?.timezone ?? defaults.timezone ?? 'UTC')}` });
        onDone();
      },
      onError: (err) => toast({ title: 'Not booked', description: apiError(err), variant: 'destructive' }),
    });
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="book-patient">Patient</Label>
          {fixedPatient ? <p className="rounded-md border px-3 py-2 text-sm">{fixedPatient.name}</p>
            : <PatientPicker id="book-patient" value={patient} onChange={(p) => { setPatient(p); setPlanItemIds([]); }} />}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="book-type">Visit type</Label>
          <Select value={visitType} onValueChange={(v) => setVisitType(v as VisitType)}>
            <SelectTrigger id="book-type"><SelectValue /></SelectTrigger>
            <SelectContent>{VISIT_TYPES.map((t) => <SelectItem key={t} value={t}>{VISIT_TYPE_LABEL[t]}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="book-dentist">Dentist</Label>
          <StaffPicker id="book-dentist" value={dentist} onChange={(s) => { setDentist(s); if (!fixedSlot) setSlot(null); }} placeholder="Search dentists" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="book-assistant">Assistant (optional)</Label>
          <StaffPicker id="book-assistant" value={assistant} onChange={setAssistant} placeholder="Search assistants" />
        </div>
      </div>

      <div className="space-y-2">
        <Label>Procedures</Label>
        {patient && <PlanItemPicker patientId={patient.id} value={planItemIds} onChange={(v) => { setPlanItemIds(v); if (!fixedSlot) setSlot(null); }} />}
        <CodePicker value={codes} onChange={(v) => { setCodes(v); if (!fixedSlot) setSlot(null); }} />
        <div className="flex items-center gap-2">
          <Label htmlFor="book-duration" className="text-xs font-normal text-muted-foreground">Time with patient (min, optional)</Label>
          <Input id="book-duration" type="number" min={5} max={480} step={5} className="h-8 w-24" value={duration}
            onChange={(e) => { setDuration(e.target.value); if (!fixedSlot) setSlot(null); }} />
        </div>
      </div>

      {fixedSlot ? (
        <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
          {chairs.find((c) => c.chairId === fixedSlot.chairId)?.name ?? 'Chair'}, {dateTimeIn(fixedSlot.start, defaults.timezone ?? 'UTC')}
        </p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="book-date">Date</Label>
              <Input id="book-date" type="date" className="w-44" value={date} onChange={(e) => { setDate(e.target.value); setSlot(null); }} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="book-chair">Chair</Label>
              <Select value={chairId} onValueChange={(v) => { setChairId(v); setSlot(null); }}>
                <SelectTrigger id="book-chair" className="w-56"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">Any chair</SelectItem>
                  {chairs.map((c) => <SelectItem key={c.chairId} value={c.chairId}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          {dentist ? (
            <SlotPicker result={slots.data} isLoading={slots.isLoading} error={slots.error ? apiError(slots.error) : null} value={slot} onChange={setSlot} />
          ) : <p className="text-sm text-muted-foreground">Pick the dentist to see free times.</p>}
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="book-notes">Notes</Label>
        <Textarea id="book-notes" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>

      <DialogFooter>
        <Button onClick={submit} disabled={!patient || !dentist || !slot || book.isPending}>
          {book.isPending ? 'Booking…' : 'Book visit'}
        </Button>
      </DialogFooter>
    </div>
  );
}

/** Search patients by name or MRN. */
export function PatientPicker({ id, value, onChange }: { id: string; value: PickedPatient | null; onChange: (p: PickedPatient | null) => void }) {
  const [text, setText] = useState('');
  const search = useDebouncedValue(text.trim(), 300);
  const { data, isLoading } = usePatients({ search, limit: 8 }, { enabled: search.length >= 2 });
  if (value) {
    return (
      <div className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
        <span>{value.name}{value.mrn && <span className="ms-2 text-xs text-muted-foreground">{value.mrn}</span>}</span>
        <Button variant="ghost" size="sm" onClick={() => onChange(null)}>Change</Button>
      </div>
    );
  }
  return (
    <>
      <Input id={id} placeholder="Name or MRN" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
      {search.length >= 2 && (
        <ul className="max-h-48 overflow-y-auto rounded-md border text-sm" role="listbox" aria-label="Patients">
          {isLoading && <li className="px-3 py-2 text-muted-foreground">Searching…</li>}
          {data?.data?.length === 0 && <li className="px-3 py-2 text-muted-foreground">No match</li>}
          {data?.data?.map((p) => {
            const name = p.fullName || `${p.firstName} ${p.lastName}`;
            return (
              <li key={p.id}>
                <button type="button" role="option" aria-selected={false} className="w-full px-3 py-2 text-start hover:bg-muted"
                  onClick={() => { onChange({ id: p.id, name, mrn: p.mrn }); setText(''); }}>
                  {name}<span className="ms-2 text-xs text-muted-foreground">{p.mrn}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/** Catalogue procedures added by code or name. */
export function CodePicker({ value, onChange }: { value: string[]; onChange: (codes: string[]) => void }) {
  const [text, setText] = useState('');
  const search = useDebouncedValue(text.trim(), 300);
  const { data } = useDentalCatalog({ search: search || undefined, limit: 8 });
  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((c) => (
            <span key={c} className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs">
              {c}
              <button type="button" aria-label={`Remove ${c}`} onClick={() => onChange(value.filter((x) => x !== c))}><X className="h-3 w-3" /></button>
            </span>
          ))}
        </div>
      )}
      <Input aria-label="Add a procedure" placeholder="Add a procedure: code or name" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
      {search && (
        <ul className="max-h-40 overflow-y-auto rounded-md border text-sm" role="listbox" aria-label="Procedures">
          {data?.data.filter((c) => !value.includes(c.code)).map((c) => (
            <li key={c.id}>
              <button type="button" role="option" aria-selected={false} className="w-full px-3 py-1.5 text-start hover:bg-muted"
                onClick={() => { onChange([...value, c.code]); setText(''); }}>
                <span className="font-mono text-xs">{c.code}</span> {c.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Items of the patient's open treatment plan that can be booked. */
function PlanItemPicker({ patientId, value, onChange }: { patientId: string; value: string[]; onChange: (ids: string[]) => void }) {
  const { data: plans = [] } = usePlans(patientId);
  const open = plans.find((p) => OPEN_PLAN_STATUSES.includes(p.status));
  const { data: plan } = usePlan(open?.id ?? null);
  const items = (plan?.items ?? []).filter((i) => BOOKABLE_ITEM_STATUSES.includes(i.status));
  if (!items.length) return null;
  return (
    <fieldset className="space-y-1 rounded-md border p-3">
      <legend className="px-1 text-xs text-muted-foreground">From plan: {plan?.title}</legend>
      {items.map((i) => (
        <label key={i.id} className="flex items-center gap-2 text-sm">
          <Checkbox checked={value.includes(i.id)}
            onChange={(e) => onChange(e.target.checked ? [...value, i.id] : value.filter((x) => x !== i.id))} />
          <span className="font-mono text-xs">{i.code}</span> {i.name}
          {i.teeth.length > 0 && <span className="text-xs text-muted-foreground">{i.teeth.join(', ')}</span>}
        </label>
      ))}
    </fieldset>
  );
}
