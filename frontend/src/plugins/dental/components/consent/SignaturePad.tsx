'use client';

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Eraser } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface SignaturePadHandle {
  /** The drawing as a PNG, or null when nothing was drawn. */
  toBlob: () => Promise<Blob | null>;
  clear: () => void;
}

/**
 * A signature box drawn with mouse, pen or finger (pointer events), saved as
 * PNG with a white background so it reads the same on paper and in dark mode.
 */
export const SignaturePad = forwardRef<SignaturePadHandle, { label: string; onChange?: (signed: boolean) => void }>(
  function SignaturePad({ label, onChange }, ref) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const drawing = useRef(false);
    const last = useRef<{ x: number; y: number } | null>(null);
    const [signed, setSigned] = useState(false);

    const reset = useCallback(() => {
      const c = canvas.current;
      if (!c) return;
      const ratio = window.devicePixelRatio || 1;
      const { width, height } = c.getBoundingClientRect();
      c.width = Math.round(width * ratio);
      c.height = Math.round(height * ratio);
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      setSigned(false);
      onChange?.(false);
    }, [onChange]);

    useEffect(() => { reset(); }, [reset]);

    useImperativeHandle(ref, () => ({
      clear: reset,
      toBlob: () => new Promise((resolve) => {
        if (!signed || !canvas.current) { resolve(null); return; }
        canvas.current.toBlob((b) => resolve(b), 'image/png');
      }),
    }), [reset, signed]);

    const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const r = e.currentTarget.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      drawing.current = true;
      last.current = point(e);
    };
    const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!drawing.current || !last.current) return;
      const ctx = e.currentTarget.getContext('2d');
      if (!ctx) return;
      const p = point(e);
      ctx.beginPath();
      ctx.moveTo(last.current.x, last.current.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      last.current = p;
      if (!signed) { setSigned(true); onChange?.(true); }
    };
    const up = () => { drawing.current = false; last.current = null; };

    return (
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">{label}</span>
          <Button type="button" variant="ghost" size="sm" onClick={reset}><Eraser className="me-1 h-3.5 w-3.5" />Clear</Button>
        </div>
        <canvas
          ref={canvas}
          role="img"
          aria-label={`${label}: ${signed ? 'signed' : 'draw the signature here'}`}
          className="h-32 w-full touch-none rounded-md border border-dashed border-input bg-white"
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up}
        />
      </div>
    );
  },
);
