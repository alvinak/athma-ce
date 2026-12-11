'use client';

import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';
import { dayPart, zonedParts, type DayPart } from '../../lib/rules/scheduling';
import type { SlotsResult } from '../../types';
import { timeIn } from './schedule-style';

export interface PickedSlot { chairId: string; start: string }

const PART_LABEL: Record<DayPart, string> = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' };

/** Free start times per chair, grouped by part of the day, in the facility timezone. */
export function SlotPicker({ result, isLoading, error, value, onChange }: {
  result: SlotsResult | undefined;
  isLoading: boolean;
  error: string | null;
  value: PickedSlot | null;
  onChange: (slot: PickedSlot) => void;
}) {
  if (error) return <p className="text-sm text-destructive">Could not find times: {error}</p>;
  if (isLoading || !result) return <Skeleton className="h-24 w-full" />;
  const tz = result.timezone;
  const withTimes = result.chairs.filter((c) => c.starts.length);
  if (!withTimes.length) {
    return <p className="text-sm text-muted-foreground">No free time that day for this dentist and chair. Try another day or chair.</p>;
  }
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        {result.quote.procedureMinutes} min with the patient
        {result.quote.prepMinutes ? `, ${result.quote.prepMinutes} min set-up` : ''}
        {result.quote.cleanupMinutes ? `, ${result.quote.cleanupMinutes} min cleanup` : ''}. Times are {tz}.
      </p>
      {withTimes.map((chair) => {
        const parts = new Map<DayPart, string[]>();
        for (const s of chair.starts) {
          const p = dayPart(zonedParts(Date.parse(s), tz).hour);
          parts.set(p, [...(parts.get(p) ?? []), s]);
        }
        return (
          <section key={chair.chairId} aria-label={chair.name} className="space-y-2">
            <h4 className="text-sm font-medium">{chair.name}
              {chair.quote.cleanupMinutes !== result.quote.cleanupMinutes && (
                <span className="ms-2 text-xs font-normal text-muted-foreground">{chair.quote.cleanupMinutes} min cleanup</span>
              )}
            </h4>
            {[...parts.entries()].map(([part, starts]) => (
              <div key={part} className="flex flex-wrap items-center gap-1.5">
                <span className="w-20 text-xs text-muted-foreground">{PART_LABEL[part]}</span>
                {starts.map((s) => {
                  const active = value?.chairId === chair.chairId && value.start === s;
                  return (
                    <button key={s} type="button" aria-pressed={active}
                      className={cn('rounded-md border px-2 py-1 text-xs tabular-nums hover:bg-muted',
                        active && 'border-primary bg-primary text-primary-foreground hover:bg-primary')}
                      onClick={() => onChange({ chairId: chair.chairId, start: s })}>
                      {timeIn(s, tz)}
                    </button>
                  );
                })}
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
