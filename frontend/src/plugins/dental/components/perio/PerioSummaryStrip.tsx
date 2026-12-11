import type { PerioSummary } from '../../lib/rules/perio';

const fmt = (v: number | null | undefined, unit = '') => (v === null || v === undefined ? '—' : `${v}${unit}`);

/** Key exam numbers in one row. */
export function PerioSummaryStrip({ summary, alertMm }: { summary: Partial<PerioSummary>; alertMm: number }) {
  const items: Array<[string, string, boolean?]> = [
    ['Sites', fmt(summary.sitesRecorded)],
    ['Mean PD', fmt(summary.meanProbingDepth, ' mm')],
    ['Mean CAL', fmt(summary.meanCal, ' mm')],
    ['Max PD', fmt(summary.maxProbingDepth, ' mm'), (summary.maxProbingDepth ?? 0) >= alertMm],
    ['Bleeding', fmt(summary.bleedingPercent, '%'), (summary.bleedingPercent ?? 0) >= 30],
    ['Plaque', fmt(summary.plaquePercent, '%')],
    ['PD ≥ 4 mm', fmt(summary.sites4mmPlus)],
    [`PD ≥ ${alertMm} mm`, fmt(summary.sitesAtOrAboveAlert), (summary.sitesAtOrAboveAlert ?? 0) > 0],
    ['Mobile teeth', fmt(summary.mobileTeeth)],
    ['Furcations', fmt(summary.furcationTeeth)],
  ];
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5 lg:grid-cols-10">
      {items.map(([label, value, warn]) => (
        <div key={label} className="rounded-md border px-2 py-1.5">
          <dt className="text-[11px] text-muted-foreground">{label}</dt>
          <dd className={`text-sm font-semibold tabular-nums ${warn ? 'text-red-700 dark:text-red-400' : ''}`}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
