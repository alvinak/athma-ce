'use client';

import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToneBadge } from '@/components/ui/tone-badge';
import { useToast } from '@/components/ui/use-toast';
import { useChairBlock, useChairs, useHoldMutation, useHolds, useSaveChair, useSchedulingReference } from '../../hooks/use-scheduling';
import { apiError, humanize } from '../../lib/format';
import { useHasPermission } from '../../lib/permissions';
import { CHAIR_CAPABILITIES, zonedParts, zonedTime, type WeeklyHours } from '../../lib/rules/scheduling';
import type { DentalChair } from '../../types';
import { chairTone, DAY_NAMES, dateTimeIn, timeIn } from './schedule-style';

const COLORS = ['sky', 'teal', 'violet', 'emerald', 'amber', 'rose', 'indigo', 'cyan'];

/** Chairs with their opening hours, emergency holds and maintenance blocks. */
export function ChairSettings() {
  const canManage = useHasPermission('dental.schedule.manage');
  const { data: chairs = [], isLoading, error } = useChairs(true);
  const { data: ref } = useSchedulingReference();
  const tz = ref?.timezone ?? 'UTC';
  const [editing, setEditing] = useState<DentalChair | 'new' | null>(null);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle>Chairs</CardTitle>
            <CardDescription>Each chair is a facility space; its hours are what booking offers. Times are {tz}.</CardDescription>
          </div>
          {canManage && <Button onClick={() => setEditing('new')}><Plus className="me-1 h-4 w-4" />Add chair</Button>}
        </CardHeader>
        <CardContent>
          {error ? <p className="text-sm text-destructive">Could not load chairs: {apiError(error)}</p> : isLoading ? <Skeleton className="h-24 w-full" /> : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Chair</TableHead>
                  <TableHead>Hours</TableHead>
                  <TableHead>Cleanup</TableHead>
                  <TableHead>Used for</TableHead>
                  <TableHead className="text-end" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {!chairs.length && <TableRow><TableCell colSpan={5} className="text-center text-sm text-muted-foreground">No chairs yet.</TableCell></TableRow>}
                {chairs.map((c, i) => (
                  <TableRow key={c.chairId} className={c.active ? undefined : 'opacity-60'}>
                    <TableCell>
                      <ToneBadge tone={chairTone(c.color, i)} withDot>{c.name}</ToneBadge>
                      <span className="ms-2 text-xs text-muted-foreground">{c.code}{c.active ? '' : ' · not in use'}</span>
                    </TableCell>
                    <TableCell className="text-xs" dir="ltr">{hoursText(c.hours)}</TableCell>
                    <TableCell className="text-sm">{c.defaultCleanupMinutes === null ? 'Default' : `${c.defaultCleanupMinutes} min`}</TableCell>
                    <TableCell className="text-xs">{c.capabilities.map(humanize).join(', ') || '—'}</TableCell>
                    <TableCell className="text-end">{canManage && <Button size="sm" variant="outline" onClick={() => setEditing(c)}>Edit</Button>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <HoldsCard chairs={chairs.filter((c) => c.active)} tz={tz} canManage={canManage} />
      {canManage && <BlockCard chairs={chairs.filter((c) => c.active)} tz={tz} />}
      {editing && <ChairDialog chair={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function hoursText(hours: WeeklyHours[]): string {
  if (!hours.length) return 'No hours: not bookable';
  const byText = new Map<string, number[]>();
  for (const h of hours) {
    const key = `${h.startTime}–${h.endTime}`;
    byText.set(key, [...(byText.get(key) ?? []), h.dayOfWeek]);
  }
  return [...byText.entries()].map(([t, days]) => `${days.map((d) => DAY_NAMES[d]).join(' ')} ${t}`).join('; ');
}

function ChairDialog({ chair, onClose }: { chair: DentalChair | null; onClose: () => void }) {
  const { toast } = useToast();
  const save = useSaveChair();
  const [name, setName] = useState(chair?.name ?? '');
  const [code, setCode] = useState(chair?.code ?? '');
  const [color, setColor] = useState(chair?.color ?? 'sky');
  const [sortOrder, setSortOrder] = useState(String(chair?.sortOrder ?? 0));
  const [cleanup, setCleanup] = useState(chair?.defaultCleanupMinutes === null || chair?.defaultCleanupMinutes === undefined ? '' : String(chair.defaultCleanupMinutes));
  const [caps, setCaps] = useState<string[]>(chair?.capabilities ?? []);
  const [active, setActive] = useState(chair?.active ?? true);
  const [hours, setHours] = useState<WeeklyHours[]>(chair?.hours ?? [1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, startTime: '09:00', endTime: '17:00' })));
  const setRow = (i: number, patch: Partial<WeeklyHours>) => setHours(hours.map((h, j) => (j === i ? { ...h, ...patch } : h)));
  const submit = () => save.mutate({
    chairId: chair?.chairId,
    body: {
      name: name.trim(), code: code.trim() || null, color, sortOrder: Number(sortOrder) || 0,
      defaultCleanupMinutes: cleanup === '' ? null : Number(cleanup), capabilities: caps, hours, ...(chair ? { active } : {}),
    },
  }, {
    onSuccess: (c) => { toast({ title: `${c.name} saved` }); onClose(); },
    onError: (err) => toast({ title: 'Chair not saved', description: apiError(err), variant: 'destructive' }),
  });
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{chair ? `Edit ${chair.name}` : 'Add chair'}</DialogTitle>
          <DialogDescription>{chair ? 'A new name or code is copied to the facility space.' : 'Creates a dental chair space in this facility.'}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="ch-name">Name</Label><Input id="ch-name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="ch-code">Code</Label><Input id="ch-code" maxLength={30} value={code} onChange={(e) => setCode(e.target.value)} /></div>
          <div className="space-y-1.5">
            <Label htmlFor="ch-color">Colour</Label>
            <Select value={color} onValueChange={setColor}>
              <SelectTrigger id="ch-color"><SelectValue /></SelectTrigger>
              <SelectContent>{COLORS.map((c) => <SelectItem key={c} value={c}>{humanize(c)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5"><Label htmlFor="ch-order">Board order</Label><Input id="ch-order" type="number" min={0} max={999} value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} /></div>
          <div className="space-y-1.5">
            <Label htmlFor="ch-cleanup">Cleanup (min)</Label>
            <Input id="ch-cleanup" type="number" min={0} max={120} placeholder="Facility default" value={cleanup} onChange={(e) => setCleanup(e.target.value)} />
          </div>
          {chair && (
            <label className="flex items-center gap-2 self-end pb-2 text-sm"><Switch checked={active} onCheckedChange={setActive} />In use</label>
          )}
        </div>
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium">Used for</legend>
          <div className="flex flex-wrap gap-3">
            {CHAIR_CAPABILITIES.map((c) => (
              <label key={c} className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" checked={caps.includes(c)} onChange={(e) => setCaps(e.target.checked ? [...caps, c] : caps.filter((x) => x !== c))} />
                {humanize(c)}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Opening hours</legend>
          {hours.map((h, i) => (
            <div key={i} className="flex items-center gap-2">
              <Select value={String(h.dayOfWeek)} onValueChange={(v) => setRow(i, { dayOfWeek: Number(v) })}>
                <SelectTrigger className="w-28" aria-label="Day"><SelectValue /></SelectTrigger>
                <SelectContent>{DAY_NAMES.map((d, n) => <SelectItem key={d} value={String(n)}>{d}</SelectItem>)}</SelectContent>
              </Select>
              <Input type="time" step={300} className="w-32" aria-label="Opens" value={h.startTime} onChange={(e) => setRow(i, { startTime: e.target.value })} />
              <span aria-hidden>–</span>
              <Input type="time" step={300} className="w-32" aria-label="Closes" value={h.endTime} onChange={(e) => setRow(i, { endTime: e.target.value })} />
              <Button size="icon" variant="ghost" aria-label="Remove period" onClick={() => setHours(hours.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          <Button size="sm" variant="outline" onClick={() => setHours([...hours, { dayOfWeek: 1, startTime: '09:00', endTime: '17:00' }])}>
            <Plus className="me-1 h-4 w-4" />Add period
          </Button>
        </fieldset>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!name.trim() || save.isPending} onClick={submit}>{save.isPending ? 'Saving…' : 'Save'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A chair, date and from–to in facility time, for holds and blocks. */
function useWindow(tz: string) {
  const [chairId, setChairId] = useState('');
  const [date, setDate] = useState(() => zonedParts(Date.now(), tz).date);
  const [from, setFrom] = useState('14:00');
  const [to, setTo] = useState('15:00');
  const valid = !!chairId && !!date && /^\d{2}:\d{2}$/.test(from) && /^\d{2}:\d{2}$/.test(to) && to > from;
  const instants = () => ({ startTime: new Date(zonedTime(date, from, tz)).toISOString(), endTime: new Date(zonedTime(date, to, tz)).toISOString() });
  return { chairId, setChairId, date, setDate, from, setFrom, to, setTo, valid, instants };
}

function WindowFields({ w, chairs, idPrefix }: { w: ReturnType<typeof useWindow>; chairs: DentalChair[]; idPrefix: string }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-chair`}>Chair</Label>
        <Select value={w.chairId} onValueChange={w.setChairId}>
          <SelectTrigger id={`${idPrefix}-chair`} className="w-52"><SelectValue placeholder="Choose a chair" /></SelectTrigger>
          <SelectContent>{chairs.map((c) => <SelectItem key={c.chairId} value={c.chairId}>{c.name}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5"><Label htmlFor={`${idPrefix}-date`}>Date</Label><Input id={`${idPrefix}-date`} type="date" className="w-40" value={w.date} onChange={(e) => w.setDate(e.target.value)} /></div>
      <div className="space-y-1.5"><Label htmlFor={`${idPrefix}-from`}>From</Label><Input id={`${idPrefix}-from`} type="time" step={300} className="w-28" value={w.from} onChange={(e) => w.setFrom(e.target.value)} /></div>
      <div className="space-y-1.5"><Label htmlFor={`${idPrefix}-to`}>To</Label><Input id={`${idPrefix}-to`} type="time" step={300} className="w-28" value={w.to} onChange={(e) => w.setTo(e.target.value)} /></div>
    </div>
  );
}

function HoldsCard({ chairs, tz, canManage }: { chairs: DentalChair[]; tz: string; canManage: boolean }) {
  const { toast } = useToast();
  const { data: holds = [] } = useHolds();
  const mutate = useHoldMutation();
  const w = useWindow(tz);
  const [notes, setNotes] = useState('');
  const chairName = (id: string) => chairs.find((c) => c.chairId === id)?.name ?? 'Chair';
  const upcoming = holds.filter((h) => h.status === 'held');
  return (
    <Card>
      <CardHeader>
        <CardTitle>Emergency holds</CardTitle>
        <CardDescription>Chair time kept free for emergencies. An unused hold is released for normal booking shortly before it starts.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {canManage && (
          <div className="flex flex-wrap items-end gap-2">
            <WindowFields w={w} chairs={chairs} idPrefix="hold" />
            <Input aria-label="Hold note" className="w-56" placeholder="Note (optional)" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
            <Button disabled={!w.valid || mutate.isPending} onClick={() => mutate.mutate({ chairId: w.chairId, ...w.instants(), notes: notes.trim() || undefined }, {
              onSuccess: () => { toast({ title: 'Emergency hold added' }); setNotes(''); },
              onError: (err) => toast({ title: 'Hold not added', description: apiError(err), variant: 'destructive' }),
            })}>Hold time</Button>
          </div>
        )}
        {!upcoming.length ? <p className="text-sm text-muted-foreground">No holds in the next two weeks.</p> : (
          <ul className="divide-y rounded-md border text-sm">
            {upcoming.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <span>
                  {chairName(h.chairSpaceId)} · <span dir="ltr">{dateTimeIn(h.startTime, tz)}–{timeIn(h.endTime, tz)}</span>
                  <span className="ms-2 text-xs text-muted-foreground">released {dateTimeIn(h.releaseAt, tz)}{h.notes ? ` · ${h.notes}` : ''}</span>
                </span>
                {canManage && (
                  <Button size="sm" variant="ghost" disabled={mutate.isPending} onClick={() => mutate.mutate({ releaseId: h.id }, {
                    onSuccess: () => toast({ title: 'Hold released' }),
                    onError: (err) => toast({ title: 'Not released', description: apiError(err), variant: 'destructive' }),
                  })}>Release</Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function BlockCard({ chairs, tz }: { chairs: DentalChair[]; tz: string }) {
  const { toast } = useToast();
  const mutate = useChairBlock();
  const w = useWindow(tz);
  const [reason, setReason] = useState('');
  return (
    <Card>
      <CardHeader>
        <CardTitle>Maintenance</CardTitle>
        <CardDescription>Takes a chair out of booking (servicing, repairs). Blocks show on the chair board, where they can be removed.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-end gap-2">
        <WindowFields w={w} chairs={chairs} idPrefix="block" />
        <Input aria-label="Maintenance reason" className="w-56" placeholder="Reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        <Button disabled={!w.valid || mutate.isPending} onClick={() => mutate.mutate({ chairId: w.chairId, ...w.instants(), reason: reason.trim() || undefined }, {
          onSuccess: () => { toast({ title: 'Chair blocked' }); setReason(''); },
          onError: (err) => toast({ title: 'Not blocked', description: apiError(err), variant: 'destructive' }),
        })}>Block chair</Button>
      </CardContent>
    </Card>
  );
}
