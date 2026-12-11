'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Search } from 'lucide-react';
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
import { useRecall, useRecallMutation, useRecalls } from '../../hooks/use-scheduling';
import { apiError, humanize } from '../../lib/format';
import { useHasPermission } from '../../lib/permissions';
import { CONTACT_METHODS, CONTACT_OUTCOMES, RECALL_KINDS, RECALL_TRIGGERS } from '../../lib/rules/recall';
import type { Recall } from '../../types';
import { dateText } from '../lab/lab-style';
import { BookVisitDialog } from './BookVisitDialog';
import { RECALL_KIND_LABEL, URGENCY } from './schedule-style';

const PAGE_SIZE = 25;

/** The procedure a recall visit is usually booked for: the first code that sets that kind of recall. */
export const recallCodes = (kind: string): string[] => {
  const code = RECALL_TRIGGERS.find((t) => t.kind === kind)?.codes[0];
  return code ? [code] : [];
};

/** Recalls across the tenant: overdue first by due date. Log calls, book or cancel. */
export function RecallsView() {
  const { locale } = useParams() as { locale: string };
  const canManage = useHasPermission('dental.recall.manage');
  const canBook = useHasPermission('dental.schedule.book');
  const [status, setStatus] = useState('due');
  const [urgency, setUrgency] = useState('all');
  const [kind, setKind] = useState('all');
  const [text, setText] = useState('');
  const search = useDebouncedValue(text.trim(), 300);
  const [page, setPage] = useState(1);
  const [contactFor, setContactFor] = useState<Recall | null>(null);
  const [booking, setBooking] = useState<Recall | null>(null);
  const [cancelling, setCancelling] = useState<Recall | null>(null);
  const { data, isLoading, error } = useRecalls({
    status, urgency: urgency === 'all' ? undefined : urgency, kind: kind === 'all' ? undefined : kind, search: search || undefined, page, limit: PAGE_SIZE,
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden />
          <Input className="ps-8" aria-label="Search recalls" placeholder="Patient name or MRN" value={text}
            onChange={(e) => { setText(e.target.value); setPage(1); }} />
        </div>
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
          <SelectTrigger className="w-36" aria-label="Status"><SelectValue /></SelectTrigger>
          <SelectContent>
            {['due', 'booked', 'completed', 'cancelled', 'all'].map((s) => <SelectItem key={s} value={s}>{s === 'all' ? 'All' : humanize(s)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={urgency} onValueChange={(v) => { setUrgency(v); setPage(1); }}>
          <SelectTrigger className="w-36" aria-label="Due"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Any due date</SelectItem>
            {['overdue', 'due_soon', 'later'].map((u) => <SelectItem key={u} value={u}>{URGENCY[u]?.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={kind} onValueChange={(v) => { setKind(v); setPage(1); }}>
          <SelectTrigger className="w-44" aria-label="Kind"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All kinds</SelectItem>
            {RECALL_KINDS.map((k) => <SelectItem key={k} value={k}>{RECALL_KIND_LABEL[k]}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {error ? <p className="text-sm text-destructive">Could not load recalls: {apiError(error)}</p> : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Patient</TableHead>
                <TableHead>Recall</TableHead>
                <TableHead>Due</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-end">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={6}><Skeleton className="h-8 w-full" /></TableCell></TableRow>}
              {!isLoading && !data?.items.length && (
                <TableRow><TableCell colSpan={6} className="text-center text-sm text-muted-foreground">No recalls match.</TableCell></TableRow>
              )}
              {data?.items.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Link className="font-medium hover:underline" href={`/${locale}/patients/${r.patientId}?tab=dental&dentalTab=visits`}>{r.patientName}</Link>
                    <div className="text-xs text-muted-foreground">{r.mrn}{r.patientPhone ? ` · ${r.patientPhone}` : ''}</div>
                  </TableCell>
                  <TableCell className="text-sm">{RECALL_KIND_LABEL[r.kind] ?? r.kind}</TableCell>
                  <TableCell className="text-sm">
                    {dateText(r.dueDate)}
                    {r.status === 'due' && <ToneBadge className="ms-2" tone={URGENCY[r.urgency]?.tone ?? 'slate'}>{URGENCY[r.urgency]?.label}</ToneBadge>}
                  </TableCell>
                  <TableCell className="text-sm">
                    {r.contactCount ? `${r.contactCount} attempt${r.contactCount > 1 ? 's' : ''}` : 'Not contacted'}
                    {r.lastContactAt && <div className="text-xs text-muted-foreground">Last {dateText(r.lastContactAt)}</div>}
                  </TableCell>
                  <TableCell className="text-sm">
                    {humanize(r.status)}
                    {r.closedReason && <div className="text-xs text-muted-foreground">{r.closedReason}</div>}
                  </TableCell>
                  <TableCell className="text-end">
                    <div className="flex justify-end gap-1">
                      {r.status === 'due' && canBook && <Button size="sm" onClick={() => setBooking(r)}>Book</Button>}
                      {(r.status === 'due' || r.status === 'booked') && canManage && (
                        <Button size="sm" variant="outline" onClick={() => setContactFor(r)}>Log contact</Button>
                      )}
                      {r.status === 'due' && canManage && <Button size="sm" variant="ghost" onClick={() => setCancelling(r)}>Cancel</Button>}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <ListPagination page={page} pageSize={PAGE_SIZE} total={data?.total ?? 0} onPageChange={setPage} itemLabel="recalls" />

      {contactFor && <ContactDialog recall={contactFor} onClose={() => setContactFor(null)} />}
      {cancelling && <CancelRecallDialog recall={cancelling} onClose={() => setCancelling(null)} />}
      <BookVisitDialog open={!!booking} onOpenChange={(o) => { if (!o) setBooking(null); }}
        patient={booking ? { id: booking.patientId, name: booking.patientName, mrn: booking.mrn } : null}
        defaults={booking ? { recallId: booking.id, visitType: 'dental_recall', procedureCodes: recallCodes(booking.kind) } : undefined} />
    </div>
  );
}

/** Logs a call, message or letter and shows the earlier attempts. */
export function ContactDialog({ recall, onClose }: { recall: Recall; onClose: () => void }) {
  const { toast } = useToast();
  const { data: detail } = useRecall(recall.id);
  const save = useRecallMutation();
  const [method, setMethod] = useState('phone');
  const [outcome, setOutcome] = useState('no_answer');
  const [note, setNote] = useState('');
  const submit = () => save.mutate({ kind: 'contact', id: recall.id, body: { method, outcome, note: note.trim() || undefined } }, {
    onSuccess: () => { toast({ title: 'Contact logged' }); onClose(); },
    onError: (err) => toast({ title: 'Not logged', description: apiError(err), variant: 'destructive' }),
  });
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Log contact</DialogTitle>
          <DialogDescription>{recall.patientName}: {RECALL_KIND_LABEL[recall.kind]} recall due {dateText(recall.dueDate)}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="rc-method">How</Label>
            <Select value={method} onValueChange={setMethod}>
              <SelectTrigger id="rc-method"><SelectValue /></SelectTrigger>
              <SelectContent>{CONTACT_METHODS.map((m) => <SelectItem key={m} value={m}>{humanize(m)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rc-outcome">Outcome</Label>
            <Select value={outcome} onValueChange={setOutcome}>
              <SelectTrigger id="rc-outcome"><SelectValue /></SelectTrigger>
              <SelectContent>{CONTACT_OUTCOMES.map((m) => <SelectItem key={m} value={m}>{humanize(m)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rc-note">Note</Label>
          <Textarea id="rc-note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        {detail && detail.contacts.length > 0 && (
          <ul className="max-h-40 space-y-1 overflow-y-auto rounded-md border p-2 text-xs">
            {detail.contacts.map((c) => (
              <li key={c.id}>{dateText(c.createdAt)} · {humanize(c.method)} · {humanize(c.outcome)}{c.note ? ` · ${c.note}` : ''}</li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.isPending} onClick={submit}>Log</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CancelRecallDialog({ recall, onClose }: { recall: Recall; onClose: () => void }) {
  const { toast } = useToast();
  const save = useRecallMutation();
  const [reason, setReason] = useState('');
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Cancel recall</DialogTitle>
          <DialogDescription>{recall.patientName}: {RECALL_KIND_LABEL[recall.kind]} recall due {dateText(recall.dueDate)}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="rc-reason">Reason</Label>
          <Textarea id="rc-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Back</Button>
          <Button variant="destructive" disabled={!reason.trim() || save.isPending}
            onClick={() => save.mutate({ kind: 'cancel', id: recall.id, reason: reason.trim() }, {
              onSuccess: () => { toast({ title: 'Recall cancelled' }); onClose(); },
              onError: (err) => toast({ title: 'Not cancelled', description: apiError(err), variant: 'destructive' }),
            })}>
            Cancel recall
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
