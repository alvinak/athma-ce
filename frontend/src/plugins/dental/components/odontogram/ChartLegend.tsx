import { CODE_COLOR, LEGEND } from './chart-style';

/** Key to the odontogram's colours and marks. */
export function ChartLegend({ className }: { className?: string }) {
  return (
    <ul className={`flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground ${className ?? ''}`} aria-label="Chart legend">
      {LEGEND.map((item) => {
        const color = CODE_COLOR[item.code]!;
        return (
          <li key={item.code} className="flex items-center gap-1.5">
            <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden>
              {item.swatch === 'fill' && <rect x={1} y={1} width={12} height={12} rx={2} fill={color} />}
              {item.swatch === 'border' && <rect x={2} y={2} width={10} height={10} rx={2} fill={`${color}55`} stroke={color} strokeWidth={2.5} />}
              {item.swatch === 'line' && <line x1={7} x2={7} y1={1} y2={13} stroke={color} strokeWidth={3} />}
              {item.swatch === 'circle' && <circle cx={7} cy={7} r={5} fill="none" stroke={color} strokeWidth={2} />}
              {item.swatch === 'cross' && (
                <g stroke="#64748b" strokeWidth={2}><line x1={2} y1={2} x2={12} y2={12} /><line x1={12} y1={2} x2={2} y2={12} /></g>
              )}
            </svg>
            {item.label}
          </li>
        );
      })}
    </ul>
  );
}
