'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Pill, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ToneBadge } from '@/components/ui/tone-badge';
import { useRxList } from '../../hooks/use-dental';
import { apiError, humanize, LANGUAGE_NAMES } from '../../lib/format';
import { useHasPermission } from '../../lib/permissions';
import { RxSheet } from './RxSheet';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * Dental prescriptions of an encounter (with "New prescription" when
 * `encounterId` is given and the user has `dental.rx.write`), or of the whole
 * patient. Each has a link to its printed sheet.
 */
export function RxList({ patientId, encounterId }: { patientId: string; encounterId?: string }) {
  const { locale } = useParams() as { locale: string };
  const canWrite = useHasPermission('dental.rx.write');
  const { data, isLoading, error } = useRxList(patientId, encounterId);
  const [open, setOpen] = useState(false);
  const printHref = (id: string) => `/${locale}/dental/patients/${patientId}/rx/${id}/print`;

  return (
    <section aria-labelledby="rx-heading" className="space-y-2">
      <div className="flex items-center justify-between">
        <h4 id="rx-heading" className="flex items-center gap-1.5 text-sm font-semibold"><Pill className="h-4 w-4" aria-hidden />Prescriptions</h4>
        {encounterId && canWrite && <Button size="sm" variant="outline" onClick={() => setOpen(true)}>New prescription</Button>}
      </div>
      {isLoading ? <Skeleton className="h-12 w-full" /> : error ? (
        <p className="text-sm text-destructive">Could not load prescriptions: {apiError(error)}</p>
      ) : !data?.length ? <p className="text-sm text-muted-foreground">None issued.</p> : (
        <ul className="divide-y rounded-md border">
          {data.map((rx) => (
            <li key={rx.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
              <span className="font-mono text-xs">{rx.prescriptionNumber ?? '—'}</span>
              <span className="font-medium">{rx.items.map((i) => i.drugName).join(', ')}</span>
              <span className="text-xs text-muted-foreground">{when(rx.issuedAt)} · {LANGUAGE_NAMES[rx.language] ?? rx.language}</span>
              {rx.warnings.length > 0 && <ToneBadge tone="amber" title={rx.warnings.map((w) => `${w.drug}: ${w.message}`).join('\n')}>{rx.warnings.length} warning{rx.warnings.length === 1 ? '' : 's'} considered</ToneBadge>}
              {rx.prescriptionStatus && <ToneBadge tone={rx.prescriptionStatus === 'cancelled' ? 'slate' : 'blue'}>{humanize(rx.prescriptionStatus)}</ToneBadge>}
              <Button size="sm" variant="ghost" className="ms-auto" asChild>
                <Link href={printHref(rx.id)} target="_blank"><Printer className="me-1 h-3.5 w-3.5" aria-hidden />Print</Link>
              </Button>
            </li>
          ))}
        </ul>
      )}
      {encounterId && canWrite && (
        <RxSheet patientId={patientId} encounterId={encounterId} open={open} onOpenChange={setOpen}
          onIssued={() => setOpen(false)} />
      )}
    </section>
  );
}
