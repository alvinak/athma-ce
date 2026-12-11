'use client';

import { useMemo, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { useSlots, useVisitAction } from '../../hooks/use-scheduling';
import { apiError } from '../../lib/format';
import { zonedParts, type BoardAction } from '../../lib/rules/scheduling';
import type { AppointmentMeta, SlotsQuery } from '../../types';
import { ACTION_LABEL, dateTimeIn } from './schedule-style';
import { SlotPicker, type PickedSlot } from './SlotPicker';

const NEEDS_REASON: BoardAction[] = ['cancel', 'no_show'];
const STATUS_ACTIONS: BoardAction[] = ['confirm', 'check_in', 'start', 'complete'];

/**
 * The next step as a button plus the rest in a menu. Cancel and no-show ask
 * for a reason; Move picks a new time for the same dentist, chair and length.
 */
export function VisitActions({ appointmentId, actions, meta, patientName, timezone, canUpdate, canBook, onStarted, compact = false }: {
  appointmentId: string;
  actions: BoardAction[];
  meta: AppointmentMeta | null;
  patientName: string;
  timezone: string;
  canUpdate: boolean;
  canBook: boolean;
  /** Called with the encounter id when the patient is seated. */
  onStarted?: (encounterId: string | null) => void;
  compact?: boolean;
}) {
  const { toast } = useToast();
  const act = useVisitAction();
  const [asking, setAsking] = useState<BoardAction | null>(null);
  const allowed = actions.filter((a) => (STATUS_ACTIONS.includes(a) || a === 'no_show' ? canUpdate : canBook) && (a !== 'reschedule' || !!meta));
  if (!allowed.length) return null;
  const primary = allowed.find((a) => STATUS_ACTIONS.includes(a));
  const rest = allowed.filter((a) => a !== primary);

  const run = (action: BoardAction, reason?: string) => {
    act.mutate({ appointmentId, action, reason }, {
      onSuccess: (v) => {
        toast({ title: `${patientName}: ${ACTION_LABEL[action].toLowerCase()} done` });
        if (action === 'start') onStarted?.(v.encounterId ?? v.linkedEncounterId ?? null);
        setAsking(null);
      },
      onError: (err) => toast({ title: `${ACTION_LABEL[action]} failed`, description: apiError(err), variant: 'destructive' }),
    });
  };
  const choose = (a: BoardAction) => (NEEDS_REASON.includes(a) || a === 'reschedule' ? setAsking(a) : run(a));

  return (
    <div className="flex items-center gap-1">
      {primary && (
        <Button size="sm" variant="secondary" className={compact ? 'h-6 px-2 text-xs' : undefined} disabled={act.isPending} onClick={() => choose(primary)}>
          {ACTION_LABEL[primary]}
        </Button>
      )}
      {rest.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon" variant="ghost" className={compact ? 'h-6 w-6' : 'h-8 w-8'} aria-label={`More actions for ${patientName}`}>
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {rest.map((a, i) => (
              <span key={a}>
                {i > 0 && NEEDS_REASON.includes(a) && !NEEDS_REASON.includes(rest[i - 1]!) && <DropdownMenuSeparator />}
                <DropdownMenuItem onSelect={() => choose(a)} className={NEEDS_REASON.includes(a) ? 'text-destructive' : undefined}>
                  {ACTION_LABEL[a]}
                </DropdownMenuItem>
              </span>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {asking && asking !== 'reschedule' && (
        <ReasonDialog action={asking} patientName={patientName} pending={act.isPending}
          onCancel={() => setAsking(null)} onConfirm={(reason) => run(asking, reason)} />
      )}
      {asking === 'reschedule' && meta && (
        <MoveDialog appointmentId={appointmentId} meta={meta} patientName={patientName} timezone={timezone} onClose={() => setAsking(null)} />
      )}
    </div>
  );
}

function ReasonDialog({ action, patientName, pending, onCancel, onConfirm }: {
  action: BoardAction; patientName: string; pending: boolean; onCancel: () => void; onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const required = action === 'cancel';
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onCancel(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{action === 'cancel' ? 'Cancel visit' : 'Mark as no-show'}</DialogTitle>
          <DialogDescription>{patientName}. A recall or waitlist entry this visit was booked from opens again.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="visit-reason">Reason{required ? '' : ' (optional)'}</Label>
          <Textarea id="visit-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>Back</Button>
          <Button variant="destructive" disabled={pending || (required && !reason.trim())} onClick={() => onConfirm(reason.trim())}>
            {action === 'cancel' ? 'Cancel visit' : 'Mark no-show'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MoveDialog({ appointmentId, meta, patientName, timezone, onClose }: {
  appointmentId: string; meta: AppointmentMeta; patientName: string; timezone: string; onClose: () => void;
}) {
  const { toast } = useToast();
  const act = useVisitAction();
  const [date, setDate] = useState(() => zonedParts(Date.parse(meta.startTime), timezone).date);
  const [slot, setSlot] = useState<PickedSlot | null>(null);
  const query = useMemo<SlotsQuery>(() => ({
    date, dentistId: meta.dentistStaffId, chairId: meta.chairSpaceId, procedureCodes: meta.procedureCodes, durationMinutes: meta.procedureMinutes,
  }), [date, meta]);
  const slots = useSlots(query);
  const move = () => {
    if (!slot) return;
    act.mutate({ appointmentId, action: 'reschedule', startTime: slot.start }, {
      onSuccess: () => { toast({ title: `${patientName} moved to ${dateTimeIn(slot.start, timezone)}` }); onClose(); },
      onError: (err) => toast({ title: 'Not moved', description: apiError(err), variant: 'destructive' }),
    });
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Move visit</DialogTitle>
          <DialogDescription>{patientName}, now {dateTimeIn(meta.startTime, timezone)}. Same dentist, chair and length.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="move-date">Date</Label>
          <Input id="move-date" type="date" className="w-44" value={date} onChange={(e) => { setDate(e.target.value); setSlot(null); }} />
        </div>
        <SlotPicker result={slots.data} isLoading={slots.isLoading} error={slots.error ? apiError(slots.error) : null} value={slot} onChange={setSlot} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Back</Button>
          <Button disabled={!slot || act.isPending} onClick={move}>Move visit</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
