'use client';

import { useState } from 'react';
import { CalendarPlus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { ToneBadge } from '@/components/ui/tone-badge';
import { useToast } from '@/components/ui/use-toast';
import { usePatient } from '@/modules/clinical/hooks/use-patients';
import { usePatientVisits, useRecallMutation, useSchedulingReference } from '../../hooks/use-scheduling';
import { apiError, humanize } from '../../lib/format';
import { useHasPermission } from '../../lib/permissions';
import { RECALL_KINDS } from '../../lib/rules/recall';
import type { DentalVisit, Recall } from '../../types';
import { dateText } from '../lab/lab-style';
import { BookVisitDialog, type BookDefaults } from './BookVisitDialog';
import { CancelRecallDialog, ContactDialog, recallCodes } from './RecallsView';
import { dateTimeIn, PRIORITY, RECALL_KIND_LABEL, URGENCY, VISIT_STATUS, VISIT_TYPE_LABEL } from './schedule-style';
import { VisitActions } from './VisitActions';
import { WaitlistDialog } from './WaitlistView';

const CLOSED = ['completed', 'cancelled', 'no_show'];

/** The patient's dental visits, recalls and waitlist entries, with booking. */
export function PatientVisits({ patientId }: { patientId: string }) {
  const canBook = useHasPermission('dental.schedule.book');
  const canUpdate = useHasPermission('dental.board.update');
  const canRecall = useHasPermission('dental.recall.manage');
  const { data, isLoading, error } = usePatientVisits(patientId);
  const { data: ref } = useSchedulingReference();
  const { data: patientRow } = usePatient(patientId);
  const tz = ref?.timezone ?? 'UTC';
  const patient = patientRow
    ? { id: patientId, name: patientRow.fullName || `${patientRow.firstName} ${patientRow.lastName}`, mrn: patientRow.mrn }
    : { id: patientId, name: 'Patient' };
  const [booking, setBooking] = useState<BookDefaults | null>(null);
  const [waitlisting, setWaitlisting] = useState(false);
  const [addingRecall, setAddingRecall] = useState(false);
  const [contactFor, setContactFor] = useState<Recall | null>(null);
  const [cancelling, setCancelling] = useState<Recall | null>(null);

  if (error) return <p className="text-sm text-destructive">Could not load visits: {apiError(error)}</p>;
  if (isLoading || !data) return <Skeleton className="h-40 w-full" />;
  const upcoming = data.visits.filter((v) => !CLOSED.includes(v.status)).sort((a, b) => a.startTime.localeCompare(b.startTime));
  const past = data.visits.filter((v) => CLOSED.includes(v.status));
  const openRecalls = data.recalls.filter((r) => r.status === 'due' || r.status === 'booked');
  const openWaits = data.waitlist.filter((w) => w.status === 'waiting' || w.status === 'offered');

  const visitRow = (v: DentalVisit) => {
    const status = VISIT_STATUS[v.status] ?? { label: v.status, tone: 'slate' as const };
    return (
      <li key={v.appointmentId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
        <div>
          <span className="font-medium">{dateTimeIn(v.startTime, tz)}</span>
          <span className="ms-2 text-muted-foreground">
            {VISIT_TYPE_LABEL[v.visitType] ?? v.visitType} · {v.chairName ?? 'Chair'} · {v.dentistName ?? 'Dentist'}
            {v.procedureCodes.length ? ` · ${v.procedureCodes.join(', ')}` : ''} · {v.procedureMinutes} min
          </span>
        </div>
        <div className="flex items-center gap-2">
          <ToneBadge tone={status.tone}>{status.label}</ToneBadge>
          <VisitActions appointmentId={v.appointmentId} actions={v.actions} meta={v} patientName={patient.name} timezone={tz}
            canUpdate={canUpdate} canBook={canBook} compact />
        </div>
      </li>
    );
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle>Visits</CardTitle>
            <CardDescription>Dental bookings; times are {tz}.</CardDescription>
          </div>
          {canBook && (
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setWaitlisting(true)}>Add to waitlist</Button>
              <Button onClick={() => setBooking({ timezone: tz })}><CalendarPlus className="me-1 h-4 w-4" />Book visit</Button>
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          <section aria-label="Upcoming visits">
            <h4 className="mb-1 text-sm font-medium">Upcoming</h4>
            {upcoming.length ? <ul className="divide-y rounded-md border">{upcoming.map(visitRow)}</ul>
              : <p className="text-sm text-muted-foreground">No upcoming dental visit.</p>}
          </section>
          {past.length > 0 && (
            <section aria-label="Past visits">
              <h4 className="mb-1 text-sm font-medium">Past</h4>
              <ul className="divide-y rounded-md border">{past.slice(0, 20).map(visitRow)}</ul>
            </section>
          )}
          {openWaits.length > 0 && (
            <section aria-label="Waitlist">
              <h4 className="mb-1 text-sm font-medium">On the waitlist</h4>
              <ul className="divide-y rounded-md border text-sm">
                {openWaits.map((w) => (
                  <li key={w.id} className="flex items-center justify-between gap-2 px-3 py-2">
                    <span>{w.procedureCodes.join(', ') || 'Any visit'}{w.durationMinutes ? ` · ${w.durationMinutes} min` : ''} · added {dateText(w.createdAt)}</span>
                    <ToneBadge tone={PRIORITY[w.priority]?.tone ?? 'slate'}>{PRIORITY[w.priority]?.label}</ToneBadge>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle>Recalls</CardTitle>
            <CardDescription>Set when hygiene, perio maintenance or an exam is completed, or added by hand.</CardDescription>
          </div>
          {canRecall && <Button variant="outline" onClick={() => setAddingRecall(true)}><Plus className="me-1 h-4 w-4" />Add recall</Button>}
        </CardHeader>
        <CardContent>
          {!data.recalls.length ? <p className="text-sm text-muted-foreground">No recalls.</p> : (
            <ul className="divide-y rounded-md border text-sm">
              {[...openRecalls, ...data.recalls.filter((r) => !openRecalls.includes(r))].slice(0, 20).map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span>
                    <span className="font-medium">{RECALL_KIND_LABEL[r.kind] ?? r.kind}</span> due {dateText(r.dueDate)}
                    <span className="ms-2 text-muted-foreground">{humanize(r.status)}{r.closedReason ? ` · ${r.closedReason}` : ''}
                      {r.contactCount ? ` · ${r.contactCount} contact${r.contactCount > 1 ? 's' : ''}` : ''}</span>
                  </span>
                  <span className="flex items-center gap-1">
                    {r.status === 'due' && <ToneBadge tone={URGENCY[r.urgency]?.tone ?? 'slate'}>{URGENCY[r.urgency]?.label}</ToneBadge>}
                    {r.status === 'due' && canBook && (
                      <Button size="sm" onClick={() => setBooking({ recallId: r.id, visitType: 'dental_recall', procedureCodes: recallCodes(r.kind), timezone: tz })}>Book</Button>
                    )}
                    {(r.status === 'due' || r.status === 'booked') && canRecall && <Button size="sm" variant="outline" onClick={() => setContactFor(r)}>Log contact</Button>}
                    {r.status === 'due' && canRecall && <Button size="sm" variant="ghost" onClick={() => setCancelling(r)}>Cancel</Button>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <BookVisitDialog open={!!booking} onOpenChange={(o) => { if (!o) setBooking(null); }} patient={patient} defaults={booking ?? undefined} />
      {waitlisting && <WaitlistDialog patient={patient} onClose={() => setWaitlisting(false)} />}
      {addingRecall && <RecallDialog patientId={patientId} onClose={() => setAddingRecall(false)} />}
      {contactFor && <ContactDialog recall={contactFor} onClose={() => setContactFor(null)} />}
      {cancelling && <CancelRecallDialog recall={cancelling} onClose={() => setCancelling(null)} />}
    </div>
  );
}

function RecallDialog({ patientId, onClose }: { patientId: string; onClose: () => void }) {
  const { toast } = useToast();
  const save = useRecallMutation();
  const [kind, setKind] = useState<string>('exam');
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Add recall</DialogTitle>
          <DialogDescription>One open recall of each kind per patient.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="nr-kind">Kind</Label>
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger id="nr-kind"><SelectValue /></SelectTrigger>
              <SelectContent>{RECALL_KINDS.map((k) => <SelectItem key={k} value={k}>{RECALL_KIND_LABEL[k]}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5"><Label htmlFor="nr-due">Due</Label><Input id="nr-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="nr-notes">Notes</Label><Input id="nr-notes" maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!dueDate || save.isPending} onClick={() => save.mutate({ kind: 'create', patientId, body: { kind, dueDate, notes: notes.trim() || undefined } }, {
            onSuccess: () => { toast({ title: 'Recall added' }); onClose(); },
            onError: (err) => toast({ title: 'Recall not added', description: apiError(err), variant: 'destructive' }),
          })}>Add</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
