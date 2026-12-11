'use client';

import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { formatTooth, type Numbering } from '../../lib/rules/tooth-numbering';
import type { Surface } from '../../lib/rules/surfaces';
import type { ToothState } from '../../lib/rules/tooth-state';
import { CODE_COLOR, crownCover, surfaceEdges, surfaceFill } from './chart-style';

const SLOT = 44;          // horizontal space per tooth
const C = 36;             // crown box size
const K = C * 0.3;        // inset of the occlusal/incisal square
const ROOT = 30;          // root height
const MID_GAP = 6;        // half the gap at the midline
const UPPER_CROWN_Y = 34;
const LOWER_CROWN_Y = 124;
const HEIGHT = 196;

export interface OdontogramProps {
  /** Four quadrants (UR, UL, LL, LR), each from the midline outwards, as buildDentition() returns. */
  layout: number[][];
  teeth: Map<number, ToothState>;
  numbering: Numbering;
  selected?: number | null;
  onSelect?: (tooth: number) => void;
  /** Teeth to ring, e.g. teeth that changed in a comparison. */
  highlight?: ReadonlySet<number>;
  /** Teeth drawn faded (not erupted, exfoliated, congenitally missing). */
  faded?: ReadonlySet<number>;
  /** When set, clicking a surface of the selected tooth calls this instead of selecting. */
  onSurfaceClick?: (tooth: number, surface: Surface) => void;
  /** Surfaces of the selected tooth to outline (the entry form's current choice). */
  pickedSurfaces?: string;
  className?: string;
}

interface Placed { tooth: number; x: number; upper: boolean; row: 0 | 1; index: number }

function place(layout: number[][]): Placed[][] {
  const mid = SLOT * 8 + MID_GAP;
  const row = (left: number[], right: number[], upper: boolean, r: 0 | 1): Placed[] => {
    const l = left.map((tooth, i) => ({ tooth, x: mid - MID_GAP - (i + 1) * SLOT, upper, row: r }));
    const rr = right.map((tooth, i) => ({ tooth, x: mid + MID_GAP + i * SLOT, upper, row: r }));
    return [...l.reverse(), ...rr].map((p, index) => ({ ...p, index }));
  };
  return [row(layout[0] ?? [], layout[1] ?? [], true, 0), row(layout[3] ?? [], layout[2] ?? [], false, 1)];
}

function describe(st: ToothState | undefined): string {
  if (!st) return 'no findings';
  const parts = [...st.codes.map((c) => c.replace(/_/g, ' '))];
  const bySurfaceCode = new Map<string, string[]>();
  for (const [s, codes] of Object.entries(st.surfaces)) for (const c of codes ?? []) {
    bySurfaceCode.set(c, [...(bySurfaceCode.get(c) ?? []), s]);
  }
  for (const [c, s] of bySurfaceCode) parts.push(`${c.replace(/_/g, ' ')} ${s.join('')}`);
  return parts.join(', ') || 'no findings';
}

function Tooth({
  p, st, numbering, selected, highlighted, faded, focused, hatchId, pickedSurfaces, onSelect, onSurfaceClick, onFocus, refCb,
}: {
  p: Placed; st: ToothState | undefined; numbering: Numbering; selected: boolean; highlighted: boolean; faded: boolean;
  focused: boolean; hatchId: string; pickedSurfaces: string | undefined;
  onSelect?: (t: number) => void; onSurfaceClick?: (t: number, s: Surface) => void; onFocus: () => void;
  refCb: (el: SVGGElement | null) => void;
}) {
  const x = p.x + (SLOT - C) / 2;
  const y = p.upper ? UPPER_CROWN_Y : LOWER_CROWN_Y;
  const edges = surfaceEdges(p.tooth);
  const presence = st?.presence ?? 'present';
  const absent = presence === 'missing';
  const cover = crownCover(st);
  const coverColor = cover ? CODE_COLOR[cover] : null;
  const codes = new Set(st?.codes ?? []);
  const rootTop = p.upper ? y - ROOT : y + C;
  const rootBase = p.upper ? y : y + C;
  const apexY = p.upper ? y - ROOT : y + C + ROOT;
  const label = formatTooth(p.tooth, numbering);
  const labelY = p.upper ? y + C + 14 : y - 6;
  const showRoot = presence !== 'pontic' && cover !== 'denture';

  const regions: Array<{ s: Surface; points: string }> = [
    { s: edges.top, points: `${x},${y} ${x + C},${y} ${x + C - K},${y + K} ${x + K},${y + K}` },
    { s: edges.bottom, points: `${x},${y + C} ${x + C},${y + C} ${x + C - K},${y + C - K} ${x + K},${y + C - K}` },
    { s: edges.left, points: `${x},${y} ${x + K},${y + K} ${x + K},${y + C - K} ${x},${y + C}` },
    { s: edges.right, points: `${x + C},${y} ${x + C - K},${y + K} ${x + C - K},${y + C - K} ${x + C},${y + C}` },
    { s: edges.centre, points: `${x + K},${y + K} ${x + C - K},${y + K} ${x + C - K},${y + C - K} ${x + K},${y + C - K}` },
  ];

  const click = (e: React.MouseEvent, s?: Surface) => {
    if (s && onSurfaceClick && selected) {
      e.stopPropagation();
      onSurfaceClick(p.tooth, s);
      return;
    }
    onSelect?.(p.tooth);
  };

  return (
    <g
      ref={refCb}
      role="button"
      tabIndex={focused ? 0 : -1}
      aria-pressed={selected}
      aria-label={`Tooth ${label}${numbering !== 'FDI' ? ` (FDI ${p.tooth})` : ''}: ${describe(st)}`}
      onFocus={onFocus}
      onClick={(e) => click(e)}
      className="cursor-pointer outline-none [&:focus-visible>rect.focus-ring]:opacity-100"
      opacity={faded || absent ? 0.45 : 1}
    >
      <rect className="focus-ring opacity-0" x={p.x + 1} y={p.upper ? 0 : LOWER_CROWN_Y - 16} width={SLOT - 2} height={p.upper ? UPPER_CROWN_Y + C + 20 : C + ROOT + 20}
        rx={6} fill="none" stroke="hsl(var(--ring))" strokeWidth={2} />
      {(selected || highlighted) && (
        <rect x={p.x + 1} y={p.upper ? 0 : LOWER_CROWN_Y - 16} width={SLOT - 2} height={p.upper ? UPPER_CROWN_Y + C + 20 : C + ROOT + 20}
          rx={6} fill={selected ? 'hsl(var(--primary) / 0.08)' : 'none'}
          stroke={selected ? 'hsl(var(--primary))' : '#f59e0b'} strokeWidth={selected ? 2 : 1.5} strokeDasharray={selected ? undefined : '4 3'} />
      )}

      {/* Root */}
      {showRoot && (
        codes.has('implant') ? (
          <g stroke={CODE_COLOR.implant} strokeWidth={2} fill="none">
            <rect x={x + C * 0.38} y={Math.min(rootTop, rootBase)} width={C * 0.24} height={ROOT} fill={`${CODE_COLOR.implant}33`} />
            {[0.2, 0.4, 0.6, 0.8].map((f) => {
              const yy = p.upper ? rootBase - ROOT * f : rootBase + ROOT * f;
              return <line key={f} x1={x + C * 0.32} x2={x + C * 0.68} y1={yy} y2={yy} />;
            })}
          </g>
        ) : (
          <polygon
            points={`${x + C * 0.25},${rootBase} ${x + C * 0.75},${rootBase} ${x + C * 0.6},${apexY} ${x + C * 0.4},${apexY}`}
            className="fill-card stroke-muted-foreground" strokeWidth={1}
            strokeDasharray={codes.has('unerupted') || codes.has('impacted') ? '3 2' : undefined}
          />
        )
      )}
      {codes.has('root_canal') && <line x1={x + C / 2} x2={x + C / 2} y1={rootBase} y2={apexY + (p.upper ? 3 : -3)} stroke={CODE_COLOR.root_canal} strokeWidth={3} />}
      {codes.has('post_core') && <line x1={x + C / 2} x2={x + C / 2} y1={rootBase} y2={p.upper ? rootBase - ROOT * 0.5 : rootBase + ROOT * 0.5} stroke={CODE_COLOR.post_core} strokeWidth={5} />}
      {codes.has('pulpotomy') && <rect x={x + C / 2 - 4} y={p.upper ? rootBase - 8 : rootBase} width={8} height={8} fill={CODE_COLOR.pulpotomy} />}
      {codes.has('periapical_lesion') && <circle cx={x + C / 2} cy={apexY} r={6} fill="none" stroke={CODE_COLOR.periapical_lesion} strokeWidth={2} />}

      {/* Crown */}
      {!codes.has('root_remnant') && regions.map(({ s, points }) => {
        const { fill, cariesOverlay } = surfaceFill(st?.surfaces[s]);
        const veneer = s === 'B' && codes.has('veneer');
        const picked = selected && pickedSurfaces?.includes(s);
        return (
          <g key={s} onClick={onSurfaceClick && selected ? (e) => click(e, s) : undefined}>
            <polygon points={points}
              className={fill || veneer || cover ? undefined : 'fill-card'}
              fill={fill ?? (veneer ? CODE_COLOR.veneer : cover ? `${coverColor}55` : undefined)}
              stroke={picked ? 'hsl(var(--primary))' : 'currentColor'} strokeOpacity={picked ? 1 : 0.45} strokeWidth={picked ? 2.5 : 1} />
            {cariesOverlay && <polygon points={points} fill={`url(#${hatchId})`} />}
          </g>
        );
      })}
      {cover && !codes.has('root_remnant') && (
        <rect x={x - 1} y={y - 1} width={C + 2} height={C + 2} rx={3} fill="none" stroke={coverColor!} strokeWidth={3}
          strokeDasharray={cover === 'denture' ? '4 2' : undefined} />
      )}
      {presence === 'pontic' && <line x1={p.x} x2={p.x + SLOT} y1={y + C / 2} y2={y + C / 2} stroke={CODE_COLOR.bridge_pontic} strokeWidth={3} />}
      {codes.has('fracture') && (
        <polyline points={`${x + 4},${y + 6} ${x + 14},${y + 16} ${x + 10},${y + 22} ${x + C - 4},${y + C - 6}`} fill="none" stroke={CODE_COLOR.fracture} strokeWidth={2.5} />
      )}
      {absent && (
        <g stroke="#64748b" strokeWidth={2.5}>
          <line x1={x - 2} y1={Math.min(apexY, y) - 2} x2={x + C + 2} y2={Math.max(apexY, y + C) + 2} />
          <line x1={x + C + 2} y1={Math.min(apexY, y) - 2} x2={x - 2} y2={Math.max(apexY, y + C) + 2} />
        </g>
      )}
      {codes.has('watch') && <circle cx={x + C - 2} cy={p.upper ? y + C + 10 : y - 10} r={3} fill={CODE_COLOR.watch} />}

      <text x={p.x + SLOT / 2} y={labelY} textAnchor="middle" fontSize={11} className="fill-muted-foreground font-medium"
        style={{ fontVariantNumeric: 'tabular-nums' }}>{label}</text>
    </g>
  );
}

/**
 * Odontogram: upper arch on top, lower arch below, as the dentist faces the
 * patient (patient's right on the viewer's left). Always left-to-right, also in
 * right-to-left languages, because the anatomy does not mirror.
 * Arrow keys move between teeth, Enter or Space selects.
 */
export function Odontogram({
  layout, teeth, numbering, selected = null, onSelect, highlight, faded, onSurfaceClick, pickedSurfaces, className,
}: OdontogramProps) {
  const rows = useMemo(() => place(layout), [layout]);
  const hatchId = `caries-hatch-${useId().replace(/:/g, '')}`;
  const refs = useRef(new Map<number, SVGGElement>());
  const [focus, setFocus] = useState<{ row: number; index: number }>({ row: 0, index: 0 });
  const width = (SLOT * 8 + MID_GAP) * 2;

  const move = (row: number, index: number) => {
    const r = rows[row]!;
    const i = Math.max(0, Math.min(r.length - 1, index));
    setFocus({ row, index: i });
    refs.current.get(r[i]!.tooth)?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<SVGSVGElement>) => {
    const r = rows[focus.row];
    if (!r?.length) return;
    if (e.key === 'ArrowRight') move(focus.row, focus.index + 1);
    else if (e.key === 'ArrowLeft') move(focus.row, focus.index - 1);
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const target = e.key === 'ArrowDown' ? 1 : 0;
      if (target === focus.row) return;
      const x = r[focus.index]!.x;
      const other = rows[target]!;
      let best = 0;
      other.forEach((q, i) => { if (Math.abs(q.x - x) < Math.abs(other[best]!.x - x)) best = i; });
      move(target, best);
    } else if (e.key === 'Enter' || e.key === ' ') {
      onSelect?.(r[focus.index]!.tooth);
    } else return;
    e.preventDefault();
  };

  return (
    <div dir="ltr" className={className}>
      <svg viewBox={`0 0 ${width} ${HEIGHT}`} className="h-auto w-full max-w-4xl text-foreground" role="group"
        aria-label="Dental chart: upper arch above, lower arch below" onKeyDown={onKeyDown}>
        <defs>
          <pattern id={hatchId} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1={0} y1={0} x2={0} y2={5} stroke={CODE_COLOR.caries} strokeWidth={2.5} />
          </pattern>
        </defs>
        <line x1={width / 2} x2={width / 2} y1={4} y2={HEIGHT - 4} className="stroke-border" strokeDasharray="2 4" />
        <line x1={8} x2={width - 8} y1={(UPPER_CROWN_Y + C + LOWER_CROWN_Y) / 2 + 2} y2={(UPPER_CROWN_Y + C + LOWER_CROWN_Y) / 2 + 2}
          className="stroke-border" strokeDasharray="2 4" />
        {rows.map((r, ri) => r.map((p) => (
          <Tooth
            key={p.tooth}
            p={p}
            st={teeth.get(p.tooth)}
            numbering={numbering}
            selected={selected === p.tooth}
            highlighted={!!highlight?.has(p.tooth)}
            faded={!!faded?.has(p.tooth)}
            focused={focus.row === ri && focus.index === p.index}
            hatchId={hatchId}
            pickedSurfaces={pickedSurfaces}
            onSelect={onSelect}
            onSurfaceClick={onSurfaceClick}
            onFocus={() => setFocus({ row: ri, index: p.index })}
            refCb={(el) => { if (el) refs.current.set(p.tooth, el); else refs.current.delete(p.tooth); }}
          />
        )))}
      </svg>
    </div>
  );
}

