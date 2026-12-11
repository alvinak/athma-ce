'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ListPagination } from '@/components/ui/list-pagination';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { ToneBadge } from '@/components/ui/tone-badge';
import { useToast } from '@/components/ui/use-toast';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useSaveWaitlist, useWaitlist, useWaitlistAction } from '../../hooks/use-scheduling';
import { apiError, humanize } from '../../lib/format';
import { useHasPermission } from '../../lib/permissions';
import { DAY_PARTS, type DayPart } from '../../lib/rules/scheduling';
import type { WaitlistEntry } from '../../types';
import { dateText } from '../lab/lab-style';
import { BookVisitDialog, CodePicker, PatientPicker, type PickedPatient } from './BookVisitDialog';
import { PRIORITY } from './schedule-style';

const PAGE_SIZE = 25;
const STATUS_LABEL: Record<string, string> = { waiting: 'Waiting', offered: 'Offered', booked: 'Booked', removed: 'Removed' };

/** Patients waiting for a slot: urgent first, then oldest. Book, record an offer, or take them off. */
export function WaitlistView() {
  const { locale } = useParams() as { locale: string };
  const { toast } = useToast();
  const canBook = useHasPermission('dental.schedule.book');
  const [status, setStatus] = useState('open');
  const [priority, setPriority] = useState('all');
  const [fits, setFits] = useState('');
  const [text, setText] = useState('');
  const search = useDebouncedValue(text.trim(), 300);
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [booking, setBooking] = useState<WaitlistEntry | null>(null);
  const [removing, setRemoving] = useState<WaitlistEntry | null>(null);
  const act = useWaitlistAction();
  const { data, isLoading, error } = useWaitlist({
    status, priority: priority === 'all' ? undefined : priority, fitsMinutes: fits || undefined, search: search || undefined, page, limit: PAGE_SIZE,
  });

  const offer = (e: WaitlistEntry) => act.mutate({ id: e.id, action: 'offer', note: 'Slot offered' }, {
    onSuccess: () => toast({ title: `Offer recorded for ${e.patientName}` }),
    onError: (err) => toast({ title: 'Not saved', description: apiError(err), variant: 'destructive' }),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden />
          <Input className="ps-8" aria-label="Search waitlist" placeholder="Patient name or MRN" value={text}
            onChange={(e) => { setText(e.target.value); setPage(1); }} />
        </div>
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
          <SelectTrigger className="w-40" aria-label="Status"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="open">Open</SelectItem>
            <SelectItem value="all">All</SelectItem>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={priority} onValueChange={(v) => { setPriority(v); setPage(1); }}>
          <SelectTrigger className="w-40" aria-label="Priority"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Any priority</SelectItem>
            {Object.entries(PRIORITY).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Input type="number" min={5} step={5} className="w-40" aria-label="Fits in minutes" placeholder="Fits in (min)" value={fits}
          onChange={(e) => { setFits(e.target.value); setPage(1); }} />
        {canBook && <Button onClick={() => setAdding(true)}><Plus className="me-1 h-4 w-4" />Add to waitlist</Button>}
      </div>

      {error ? <p className="text-sm text-destructive">Could not load the waitlist: {apiError(error)}</p> : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Patient</TableHead>
                <TableHead>For</TableHead>
                <TableHead>When</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Added</TableHead>
                <TableHead className="text-end">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={7}><Skeleton className="h-8 w-full" /></TableCell></TableRow>}
              {!isLoading && !data?.items.length && (
                <TableRow><TableCell colSpan={7} className="text-center text-sm text-muted-foreground">Nobody is waiting.</TableCell></TableRow>
              )}
              {data?.items.map((e) => {
                const open = e.status === 'waiting' || e.status === 'offered';
                return (
                  <TableRow key={e.id}>
                    <TableCell>
                      <Link className="font-medium hover:underline" href={`/${locale}/patients/${e.patientId}?tab=dental&dentalTab=visits`}>{e.patientName}</Link>
                      <div className="text-xs text-muted-foreground">{e.mrn}</div>
                    </TableCell>
                    <TableCell className="text-sm">
                      {e.procedureCodes.length ? e.procedureCodes.join(', ') : '—'}
                      {e.durationMinutes ? <div className="text-xs text-muted-foreground">{e.durationMinutes} min</div> : null}
                    </TableCell>
                    <TableCell className="text-sm">
                      {e.earliestDate || e.latestDate ? `${dateText(e.earliestDate)} – ${dateText(e.latestDate)}` : 'Any day'}
                      {e.dayParts.length > 0 && <div className="text-xs text-muted-foreground">{e.dayParts.map(humanize).join(', ')}</div>}
                    </TableCell>
                    <TableCell><ToneBadge tone={PRIORITY[e.priority]?.tone ?? 'slate'}>{PRIORITY[e.priority]?.label ?? e.priority}</ToneBadge></TableCell>
                    <TableCell className="text-sm">
                      {STATUS_LABEL[e.status] ?? e.status}
                      {e.statusReason && <div className="text-xs text-muted-foreground">{e.statusReason}</div>}
                    </TableCell>
                    <TableCell className="text-sm">{dateText(e.createdAt)}</TableCell>
                    <TableCell className="text-end">
                      {open && canBook && (
                        <div className="flex justify-end gap-1">
                          <Button size="sm" onClick={() => setBooking(e)}>Book</Button>
                          <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => offer(e)}>Offered</Button>
                          <Button size="sm" variant="ghost" onClick={() => setRemoving(e)}>Remove</Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      <ListPagination page={page} pageSize={PAGE_SIZE} total={data?.total ?? 0} onPageChange={setPage} itemLabel="entries" />

      {adding && <WaitlistDialog onClose={() => setAdding(false)} />}
      <BookVisitDialog open={!!booking} onOpenChange={(o) => { if (!o) setBooking(null); }}
        patient={booking ? { id: booking.patientId, name: booking.patientName, mrn: booking.mrn } : null}
        defaults={booking ? { waitlistEntryId: booking.id, procedureCodes: booking.procedureCodes, date: booking.earliestDate ?? undefined } : undefined} />
      {removing && (
        <RemoveDialog entry={removing} onClose={() => setRemoving(null)}
          onRemove={(reason) => act.mutate({ id: removing.id, action: 'remove', reason }, {
            onSuccess: () => { toast({ title: `${removing.patientName} taken off the waitlist` }); setRemoving(null); },
            onError: (err) => toast({ title: 'Not removed', description: apiError(err), variant: 'destructive' }),
          })} />
      )}
    </div>
  );
}

function RemoveDialog({ entry, onClose, onRemove }: { entry: WaitlistEntry; onClose: () => void; onRemove: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Remove from waitlist</DialogTitle>
          <DialogDescription>{entry.patientName}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="wl-reason">Reason</Label>
          <Textarea id="wl-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Back</Button>
          <Button variant="destructive" disabled={!reason.trim()} onClick={() => onRemove(reason.trim())}>Remove</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Adds a patient to the waitlist; with `patient` the patient is fixed. */
export function WaitlistDialog({ patient: fixed, onClose }: { patient?: PickedPatient; onClose: () => void }) {
  const { toast } = useToast();
  const save = useSaveWaitlist();
  const [patient, setPatient] = useState<PickedPatient | null>(fixed ?? null);
  const [codes, setCodes] = useState<string[]>([]);
  const [duration, setDuration] = useState('');
  const [earliest, setEarliest] = useState('');
  const [latest, setLatest] = useState('');
  const [parts, setParts] = useState<DayPart[]>([]);
  const [priority, setPriority] = useState<'routine' | 'soon' | 'urgent'>('routine');
  const [notes, setNotes] = useState('');
  const submit = () => {
    if (!patient) return;
    save.mutate({ body: {
      patientId: patient.id, procedureCodes: codes, durationMinutes: duration ? Number(duration) : null, earliestDate: earliest || null,
      latestDate: latest || null, dayParts: parts, priority, notes: notes.trim() || null,
    } }, {
      onSuccess: () => { toast({ title: `${patient.name} added to the waitlist` }); onClose(); },
      onError: (err) => toast({ title: 'Not added', description: apiError(err), variant: 'destructive' }),
    });
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add to waitlist</DialogTitle>
          <DialogDescription>The patient is offered an earlier or better slot when one frees up.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="wl-patient">Patient</Label>
            {fixed ? <p className="rounded-md border px-3 py-2 text-sm">{fixed.name}</p> : <PatientPicker id="wl-patient" value={patient} onChange={setPatient} />}
          </div>
          <div className="space-y-1.5"><Label>Procedures</Label><CodePicker value={codes} onChange={setCodes} /></div>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="wl-duration">Minutes</Label>
              <Input id="wl-duration" type="number" min={5} max={480} step={5} value={duration} placeholder="From procedures" onChange={(e) => setDuration(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wl-from">From</Label>
              <Input id="wl-from" type="date" value={earliest} onChange={(e) => setEarliest(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wl-to">Until</Label>
              <Input id="wl-to" type="date" value={latest} onChange={(e) => setLatest(e.target.value)} />
            </div>
          </div>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Times of day</legend>
            <div className="flex gap-4">
              {DAY_PARTS.map((p) => (
                <label key={p} className="flex items-center gap-1.5 text-sm">
                  <input type="checkbox" checked={parts.includes(p)} onChange={(e) => setParts(e.target.checked ? [...parts, p] : parts.filter((x) => x !== p))} />
                  {humanize(p)}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="space-y-1.5">
            <Label htmlFor="wl-priority">Priority</Label>
            <Select value={priority} onValueChange={(v) => setPriority(v as typeof priority)}>
              <SelectTrigger id="wl-priority"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(PRIORITY).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wl-notes">Notes</Label>
            <Textarea id="wl-notes" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!patient || save.isPending} onClick={submit}>Add</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
