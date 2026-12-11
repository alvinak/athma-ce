'use client';

import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useStaffMember } from '@/modules/foundation/hooks/use-staff';
import { useRxIssue } from '../../hooks/use-dental';
import { apiError, humanize } from '../../lib/format';
import { PrintShell } from '../PrintShell';

/**
 * Font stacks for the instruction languages. Malayalam and Devanagari need a
 * font that has the script; these are the common ones on Windows, macOS,
 * Android and Linux.
 */
const SCRIPT_FONTS: Record<string, string> = {
  ml: "'Noto Sans Malayalam', 'Manjari', 'Kartika', 'Malayalam Sangam MN', sans-serif",
  hi: "'Noto Sans Devanagari', 'Mangal', 'Kohinoor Devanagari', 'Devanagari Sangam MN', sans-serif",
  ar: "'Noto Naskh Arabic', 'Noto Sans Arabic', 'Geeza Pro', 'Segoe UI', 'Tahoma', sans-serif",
};

/**
 * The printed prescription: patient, drugs with directions, the prescriber's
 * signature line, and patient instructions in the chosen language (right to
 * left for Arabic). The drug table stays in English for the pharmacist.
 */
export function RxPrint({ patientId, rxId }: { patientId: string; rxId: string }) {
  const { data: rx, isLoading, error } = useRxIssue(rxId);
  const { data: prescriber } = useStaffMember(rx?.prescriberStaffId);

  if (isLoading) return <Skeleton className="m-6 h-96" />;
  if (error || !rx || rx.patientId !== patientId) return <p className="p-6 text-sm text-destructive">Could not load the prescription: {apiError(error)}</p>;

  const rtl = rx.language === 'ar';
  const issued = new Date(rx.issuedAt);
  const prescriberName = (prescriber as { displayName?: string } | undefined)?.displayName;

  return (
    <PrintShell title={`Prescription ${rx.prescriptionNumber ?? ''} · ${rx.patient.displayName}`}>
      <div className="no-print flex justify-end">
        <Button size="sm" onClick={() => window.print()}><Printer className="me-1 h-4 w-4" aria-hidden />Print</Button>
      </div>

      <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-3">
        <div>
          <h1 className="text-xl font-semibold">Prescription</h1>
          <p className="text-sm">{rx.prescriptionNumber}</p>
        </div>
        <dl className="grid grid-cols-[auto_auto] gap-x-3 text-sm">
          <dt className="text-muted-foreground">Patient</dt><dd className="font-medium">{rx.patient.displayName}</dd>
          <dt className="text-muted-foreground">MRN</dt><dd>{rx.patient.mrn}</dd>
          {rx.patient.ageYears != null && (<><dt className="text-muted-foreground">Age</dt><dd>{rx.patient.ageYears} years</dd></>)}
          <dt className="text-muted-foreground">Date</dt><dd>{issued.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</dd>
        </dl>
      </header>

      {rx.prescriptionStatus === 'cancelled' && (
        <p className="rounded-md border border-destructive p-2 text-center text-sm font-semibold text-destructive">CANCELLED — not valid for dispensing</p>
      )}

      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-start">
            <th className="py-1 pe-2 text-start font-semibold">℞</th>
            <th className="py-1 pe-2 text-start font-semibold">Dose</th>
            <th className="py-1 pe-2 text-start font-semibold">Route</th>
            <th className="py-1 pe-2 text-start font-semibold">How often</th>
            <th className="py-1 pe-2 text-start font-semibold">For</th>
            <th className="py-1 text-start font-semibold">Quantity</th>
          </tr>
        </thead>
        <tbody>
          {rx.items.map((i, n) => (
            <tr key={n} className="border-b align-top">
              <td className="py-1.5 pe-2">
                <div className="font-medium">{i.drugName}</div>
                {i.genericName && <div className="text-xs text-muted-foreground">{i.genericName}</div>}
                {i.instructions && (
                  <div className="text-xs" dir="auto" style={{ fontFamily: SCRIPT_FONTS[rx.language] }}>{i.instructions}</div>
                )}
              </td>
              <td className="py-1.5 pe-2">{i.dosage}</td>
              <td className="py-1.5 pe-2">{humanize(i.route)}</td>
              <td className="py-1.5 pe-2">{i.frequency}</td>
              <td className="py-1.5 pe-2">{i.duration ?? ''}</td>
              <td className="py-1.5">{i.quantity ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rx.notes && <p className="text-sm"><span className="text-muted-foreground">Notes: </span>{rx.notes}</p>}

      <div className="flex justify-end pt-8">
        <div className="w-64 border-t pt-1 text-center text-sm">
          {prescriberName ?? 'Prescriber'}<div className="text-xs text-muted-foreground">Signature</div>
        </div>
      </div>

      {rx.instructions.length > 0 && (
        <section lang={rx.language} dir={rtl ? 'rtl' : 'ltr'} className="space-y-3 border-t pt-4"
          style={{ fontFamily: SCRIPT_FONTS[rx.language] }} aria-label="Patient instructions">
          {rx.instructions.map((i) => (
            <div key={i.code} lang={i.language} dir={i.language === 'ar' ? 'rtl' : 'ltr'} style={{ fontFamily: SCRIPT_FONTS[i.language] }} className="break-inside-avoid">
              <h2 className="text-base font-semibold">{i.title}</h2>
              <p className="whitespace-pre-line text-sm leading-relaxed">{i.body}</p>
            </div>
          ))}
        </section>
      )}
    </PrintShell>
  );
}
