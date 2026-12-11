'use client';

import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useLabCase } from '../../hooks/use-dental';
import { apiError, humanize } from '../../lib/format';
import { teethText } from '../clinical/ClinicalEntryForms';
import { PrintShell } from '../PrintShell';
import { dateText } from './lab-style';

/**
 * The slip that goes to the lab with the impression or scan. Teeth are in FDI
 * (what labs read) with Universal alongside. No prices: the lab fee is
 * between the clinic and the lab.
 */
export function LabSlipPrint({ caseId }: { caseId: string }) {
  const { data: c, isLoading, error } = useLabCase(caseId);
  if (isLoading) return <Skeleton className="m-6 h-96" />;
  if (error || !c) return <p className="p-6 text-sm text-destructive">Could not load the lab case: {apiError(error)}</p>;
  const original = c.events.find((e) => e.event === 'remake_created');

  return (
    <PrintShell title={`Lab slip ${c.caseNumber}`}>
      <div className="no-print flex justify-end">
        <Button size="sm" onClick={() => window.print()}><Printer className="me-1 h-4 w-4" aria-hidden />Print</Button>
      </div>
      <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-3">
        <div>
          <h1 className="text-xl font-semibold">Lab work order</h1>
          <p className="font-mono text-sm">{c.caseNumber}</p>
          {c.remakeOfId && <p className="text-sm font-semibold">REMAKE{original?.reason ? `: ${original.reason}` : ''}</p>}
        </div>
        <dl className="grid grid-cols-[auto_auto] gap-x-3 text-sm">
          <dt className="text-muted-foreground">Lab</dt><dd className="font-medium">{c.vendorName}</dd>
          {c.vendorPhone && (<><dt className="text-muted-foreground">Phone</dt><dd>{c.vendorPhone}</dd></>)}
          <dt className="text-muted-foreground">Sent</dt><dd>{dateText(c.sentAt)}</dd>
          <dt className="text-muted-foreground">Needed by</dt><dd className="font-medium">{dateText(c.dueDate)}</dd>
        </dl>
      </header>

      <dl className="grid grid-cols-[10rem_1fr] gap-y-2 text-sm">
        <dt className="text-muted-foreground">Patient</dt><dd>{c.patientName} · {c.mrn}</dd>
        <dt className="text-muted-foreground">Work</dt><dd className="font-medium">{humanize(c.workType)}</dd>
        <dt className="text-muted-foreground">Teeth</dt>
        <dd>{c.teeth.length ? `${teethText(c.teeth, 'FDI')} (FDI) · ${teethText(c.teeth, 'UNIVERSAL')} (Universal)` : 'Not tooth-specific'}</dd>
        <dt className="text-muted-foreground">Material</dt><dd>{c.material ? (c.material === 'pfm' ? 'Porcelain fused to metal' : humanize(c.material)) : 'Lab to advise'}</dd>
        <dt className="text-muted-foreground">Shade</dt><dd className="text-base font-semibold">{c.shade ?? 'Not given'}</dd>
        <dt className="text-muted-foreground">Instructions</dt><dd className="min-h-24 whitespace-pre-line rounded-md border p-2">{c.instructions ?? ''}</dd>
      </dl>

      <div className="grid grid-cols-2 gap-8 pt-10 text-center text-sm">
        <div className="border-t pt-1">Dentist</div>
        <div className="border-t pt-1">Received by the lab</div>
      </div>
    </PrintShell>
  );
}
