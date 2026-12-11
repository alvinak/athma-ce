'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * A printable page. It renders into its own element on <body>, fixed over the
 * app on screen; when printing every other child of <body> is hidden, so the
 * dashboard chrome (fixed header, sidebar) never reaches the paper. Elements
 * with class `no-print` are left off the paper.
 */
export function PrintShell({ title, landscape = false, children }: { title: string; landscape?: boolean; children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const el = document.createElement('div');
    el.id = 'dental-print-root';
    el.className = 'bg-background text-foreground';
    document.body.appendChild(el);
    setHost(el);
    return () => { el.remove(); };
  }, []);
  useEffect(() => { document.title = title; }, [title]);
  if (!host) return null;
  return createPortal(
    <div id="dental-print" className="mx-auto max-w-4xl space-y-5 bg-background p-6 text-foreground">
      <style>{`
        #dental-print-root { position: fixed; inset: 0; z-index: 100; overflow: auto; }
        @media print {
          #dental-print-root { position: static; overflow: visible; }
          @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 12mm; }
          body > *:not(#dental-print-root) { display: none !important; }
          #dental-print { width: 100%; max-width: none; padding: 0; background: white; color: black; }
          #dental-print .no-print { display: none; }
        }
      `}</style>
      {children}
    </div>,
    host,
  );
}
