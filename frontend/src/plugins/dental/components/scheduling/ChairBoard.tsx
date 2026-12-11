'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Plus, ShieldAlert, Wrench, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ToneBadge } from '@/components/ui/tone-badge';
import { TONE_BAR, TONE_WASH } from '@/components/ui/tone-classes';
import { cn } from '@/lib/utils';
import { useBoard, useChairBlock } from '../../hooks/use-scheduling';
import { apiError } from '../../lib/format';
import { zonedTime } from '../../lib/rules/scheduling';
import type { BoardAppointment, BoardData } from '../../types';
import { BookVisitDialog, type BookDefaults } from './BookVisitDialog';
import { chairTone, timeIn, VISIT_STATUS, VISIT_TYPE_LABEL } from './schedule-style';
import { VisitActions } from './VisitActions';

const MIN = 60_000;
const PX_PER_MIN = 1.6; // a 5-minute step is 8px
const HATCH: CSSProperties = { backgroundImage: 'repeating-linear-gradient(45deg, transparent 0 4px, rgb(100 116 139 / 0.28) 4px 6px)' };

/** The board's time range: opening hours and bookings, widened to whole hours (default 08:00–18:00). */
function range(data: BoardData): { start: number; end: number } {
  let start = zonedTime(data.date, '08:00', data.timezone);
  let end = zonedTime(data.date, '18:00', data.timezone);
  for (const c of data.chairs) for (const o of c.open) { start = Math.min(start, Date.parse(o.start)); end = Math.max(end, Date.parse(o.end)); }
  for (const a of data.appointments) {
    start = Math.min(start, Date.parse(a.preparationStart ?? a.startTime));
    end = Math.max(end, Date.parse(a.cleanupEnd ?? a.endTime));
  }
  const dayStart = Date.parse(data.day.start);
  const dayEnd = Date.parse(data.day.end);
  const hour = 60 * MIN;
  start = Math.max(dayStart, dayStart + Math.floor((start - dayStart) / hour) * hour);
  end = Math.min(dayEnd, dayStart + Math.ceil((end - dayStart) / hour) * hour);
  return { start, end };
}

/**
 * One facility day, one column per chair on a 5-minute grid: visits with
 * their set-up and cleanup hatched, blocks, emergency holds, and the next
 * status step on each visit. Refreshes every 30 seconds.
 */
export function ChairBoard({ date, canBook, canUpdate, canManage }: { date: string; canBook: boolean; canUpdate: boolean; canManage: boolean }) {
  const { locale } = useParams() as { locale: string };
  const { data, isLoading, error } = useBoard(date);
  const [booking, setBooking] = useState<BookDefaults | null>(null);
  const removeBlock = useChairBlock();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);

  if (error) return <p className="text-sm text-destructive">Could not load the board: {apiError(error)}</p>;
  if (isLoading || !data) return <Skeleton className="h-[480px] w-full" />;
  if (!data.chairs.length) {
    return <p className="text-sm text-muted-foreground">No dental chairs in this facility yet.{canManage ? ' Add them under Chairs.' : ''}</p>;
  }

  const tz = data.timezone;
  const r = range(data);
  const height = ((r.end - r.start) / MIN) * PX_PER_MIN;
  const y = (ms: number) => ((Math.max(ms, r.start) - r.start) / MIN) * PX_PER_MIN;
  const h = (from: number, to: number) => Math.max(0, y(Math.min(to, r.end)) - y(from));
  const ticks: number[] = [];
  for (let t = r.start; t <= r.end; t += 30 * MIN) ticks.push(t);
  const showNow = now >= r.start && now <= r.end;

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-md border">
        <div className="flex min-w-max">
          {/* Time axis */}
          <div className="sticky start-0 z-20 w-14 shrink-0 border-e bg-background">
            <div className="h-12 border-b" />
            <div className="relative" style={{ height }}>
              {ticks.map((t) => (
                <span key={t} className="absolute end-1 -translate-y-1/2 text-[11px] tabular-nums text-muted-foreground" style={{ top: y(t) }}>
                  {timeIn(t, tz)}
                </span>
              ))}
            </div>
          </div>

          {data.chairs.map((chair, idx) => {
            const tone = chairTone(chair.color, idx);
            const appts = data.appointments.filter((a) => a.chairId === chair.chairId);
            const blocks = data.blocks.filter((b) => b.chairId === chair.chairId);
            const holds = data.holds.filter((x) => x.chairSpaceId === chair.chairId);
            const closed = closedSpans(r, chair.open.map((o) => ({ start: Date.parse(o.start), end: Date.parse(o.end) })));
            return (
              <div key={chair.chairId} className="w-60 shrink-0 border-e last:border-e-0">
                <div className="flex h-12 items-center justify-between gap-2 border-b px-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className={cn('h-2.5 w-2.5 rounded-full', TONE_BAR[tone])} aria-hidden />
                      <span className="truncate text-sm font-medium">{chair.name}</span>
                    </div>
                    <span className="text-[11px] text-muted-foreground" dir="ltr">
                      {chair.open.length ? chair.open.map((o) => `${timeIn(o.start, tz)}–${timeIn(o.end, tz)}`).join(', ') : 'Closed'}
                    </span>
                  </div>
                  {canBook && (
                    <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Book on ${chair.name}`}
                      onClick={() => setBooking({ date, chairId: chair.chairId, timezone: tz })}>
                      <Plus className="h-4 w-4" />
                    </Button>
                  )}
                </div>
                <div className="relative" style={{ height }}>
                  {ticks.map((t) => (
                    <div key={t} className={cn('absolute inset-x-0 border-t', (t - r.start) % (60 * MIN) === 0 ? 'border-border' : 'border-dashed border-border/50')}
                      style={{ top: y(t) }} />
                  ))}
                  {closed.map((c) => (
                    <div key={c.start} className="absolute inset-x-0 bg-muted/60" style={{ top: y(c.start), height: h(c.start, c.end) }} aria-hidden />
                  ))}
                  {blocks.map((b) => (
                    <div key={b.id} className="absolute inset-x-1 rounded border border-slate-400/60 bg-muted/80 p-1 text-[11px]"
                      style={{ ...HATCH, top: y(Date.parse(b.startTime)), height: h(Date.parse(b.startTime), Date.parse(b.endTime)) }}
                      title={`${b.blockType.replace('_', ' ')}${b.reason ? `: ${b.reason}` : ''}`}>
                      <span className="inline-flex items-center gap-1 rounded bg-background/80 px-1"><Wrench className="h-3 w-3" aria-hidden />
                        {b.blockType === 'maintenance' ? 'Maintenance' : b.blockType.replace('_', ' ')}{b.approvalStatus !== 'approved' ? ' (pending)' : ''}
                      </span>
                      {canManage && b.blockType !== 'emergency' && (
                        <button type="button" className="ms-1 rounded bg-background/80 p-0.5 align-middle hover:bg-background" aria-label="Remove block"
                          disabled={removeBlock.isPending} onClick={() => removeBlock.mutate({ chairId: chair.chairId, blockId: b.id })}>
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  ))}
                  {holds.map((x) => (
                    <div key={x.id} className="absolute inset-x-1 flex flex-col items-start gap-1 rounded border-2 border-dashed border-amber-500 bg-amber-50/80 p-1 text-[11px] dark:bg-amber-950/40"
                      style={{ top: y(Date.parse(x.startTime)), height: h(Date.parse(x.startTime), Date.parse(x.endTime)) }}>
                      <span className="inline-flex items-center gap-1 font-medium text-amber-800 dark:text-amber-200">
                        <ShieldAlert className="h-3 w-3" aria-hidden />Emergency hold
                      </span>
                      <span className="text-muted-foreground">Released at {timeIn(x.releaseAt, tz)}</span>
                      {canBook && (
                        <Button size="sm" variant="secondary" className="h-6 px-2 text-xs"
                          onClick={() => setBooking({ date, chairId: chair.chairId, holdId: x.id, startTime: x.startTime, timezone: tz })}>
                          Book emergency
                        </Button>
                      )}
                    </div>
                  ))}
                  {appts.map((a) => (
                    <AppointmentCard key={a.id} a={a} tz={tz} y={y} h={h} locale={locale} canBook={canBook} canUpdate={canUpdate} />
                  ))}
                  {showNow && <div className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-red-500" style={{ top: y(now) }} aria-label="Now" />}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-5 rounded border" style={HATCH} />Set-up, cleanup or block</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-5 rounded border-2 border-dashed border-amber-500" />Emergency hold</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-5 rounded bg-muted" />Chair closed</span>
        <span>Times are {tz}. Refreshes every 30 seconds.</span>
      </div>
      <BookVisitDialog open={!!booking} onOpenChange={(o) => { if (!o) setBooking(null); }} defaults={booking ?? undefined} />
    </div>
  );
}

function closedSpans(r: { start: number; end: number }, open: Array<{ start: number; end: number }>) {
  const out: Array<{ start: number; end: number }> = [];
  let t = r.start;
  for (const o of [...open].sort((a, b) => a.start - b.start)) {
    if (o.start > t) out.push({ start: t, end: o.start });
    t = Math.max(t, o.end);
  }
  if (t < r.end) out.push({ start: t, end: r.end });
  return out;
}

function AppointmentCard({ a, tz, y, h, locale, canBook, canUpdate }: {
  a: BoardAppointment; tz: string; y: (ms: number) => number; h: (from: number, to: number) => number; locale: string; canBook: boolean; canUpdate: boolean;
}) {
  const start = Date.parse(a.startTime);
  const end = Date.parse(a.endTime);
  const prep = a.preparationStart ? Date.parse(a.preparationStart) : start;
  const cleanup = a.cleanupEnd ? Date.parse(a.cleanupEnd) : end;
  const status = VISIT_STATUS[a.status] ?? { label: a.status, tone: 'slate' as const };
  const faded = a.status === 'no_show' || a.status === 'completed';
  const encounterId = a.linkedEncounterId ?? a.meta?.encounterId ?? null;
  return (
    <>
      {prep < start && <div className="absolute inset-x-2 rounded-t border border-b-0" style={{ ...HATCH, top: y(prep), height: h(prep, start) }} aria-hidden />}
      {cleanup > end && <div className="absolute inset-x-2 rounded-b border border-t-0" style={{ ...HATCH, top: y(end), height: h(end, cleanup) }} aria-hidden />}
      <article
        className={cn('absolute inset-x-1 z-[5] flex flex-col gap-0.5 overflow-hidden rounded-md border p-1.5 text-[11px] shadow-sm',
          TONE_WASH[status.tone], faded && 'opacity-60')}
        style={{ top: y(start), height: Math.max(h(start, end), 28) }}
        aria-label={`${a.patientName}, ${timeIn(a.startTime, tz)} to ${timeIn(a.endTime, tz)}, ${status.label}`}>
        <div className="flex items-start justify-between gap-1">
          <div className="min-w-0">
            <Link href={`/${locale}/patients/${a.patientId}?tab=dental&dentalTab=visits`} className="block truncate text-xs font-medium hover:underline">
              {a.patientName}
            </Link>
            <span className="inline-block tabular-nums text-muted-foreground" dir="ltr">{timeIn(a.startTime, tz)}–{timeIn(a.endTime, tz)}</span>
            {a.ageYears !== null && <span className="ms-1 text-muted-foreground">· {a.ageYears}y</span>}
            {a.meta?.procedureCodes.length ? <span className="ms-1 whitespace-nowrap text-muted-foreground" dir="ltr">· {a.meta.procedureCodes.join(', ')}</span> : null}
          </div>
          <ToneBadge tone={status.tone} className="shrink-0 text-[10px]">{status.label}</ToneBadge>
        </div>
        <div className="min-h-4 shrink-0 truncate text-muted-foreground">
          {a.meta ? VISIT_TYPE_LABEL[a.meta.visitType] ?? a.meta.visitType : 'Core booking'}
          {a.staffName ? ` · ${a.staffName}` : ''}
          {a.meta?.assistantName ? ` + ${a.meta.assistantName}` : ''}
        </div>
        <div className="mt-auto flex items-center justify-between gap-1">
          {encounterId && a.status === 'in_progress'
            ? <Link href={`/${locale}/encounters/${encounterId}/charting`} className="text-primary hover:underline">Open chart</Link>
            : <span />}
          {a.meta && (
            <VisitActions appointmentId={a.id} actions={a.actions} meta={a.meta} patientName={a.patientName} timezone={tz}
              canUpdate={canUpdate} canBook={canBook} compact />
          )}
        </div>
      </article>
    </>
  );
}
