'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToneBadge } from '@/components/ui/tone-badge';
import { useToast } from '@/components/ui/use-toast';
import { useLabAction, useLabCase } from '../../hooks/use-dental';
import { apiError, formatMinor, humanize } from '../../lib/format';
import { useHasPermission } from '../../lib/permissions';
import type { Numbering } from '../../lib/rules/tooth-numbering';
import type { LabAction, LabCase } from '../../types';
import { CHARGE_STATUS } from '../billing/ChargeStatus';
import { ReasonDialog } from '../clinical/ClinicalRecords';
import { teethText } from '../clinical/ClinicalEntryForms';
import { LabCaseDialog } from './LabCaseDialog';
import { dateText, LAB_EVENT, LAB_STATUS } from './lab-style';

const ACTION_LABEL: Record<Exclude<LabAction, 'edit'>, string> = {
  send: 'Send', receive: 'Receive', try_in: 'Try in', fit: 'Fit', remake: 'Remake', cancel: 'Cancel',
};
const ACTION_DONE: Record<string, string> = {
  send: 'Sent to the lab', receive: 'Received', try_in: 'Tried in', fit: 'Fitted', remake: 'Remake created', cancel: 'Case cancelled',
};

/** Where a case's slip prints. */
export const labSlipHref = (locale: string, id: string) => `/${locale}/dental/lab-cases/${id}/slip`;

/**
 * Lab cases with their next steps. Remake and cancel ask for a reason;
 * receiving posts the lab fee when the user may post charges.
 */
export function LabCaseTable({ cases, isLoading, numbering, showPatient = false, patientId }: {
  cases: LabCase[] | undefined;
  isLoading: boolean;
  numbering: Numbering;
  showPatient?: boolean;
  /** Needed to edit a draft (its tooth picker uses the patient's chart). */
  patientId?: string;
}) {
  const { locale } = useParams() as { locale: string };
  const { toast } = useToast();
  const canWrite = useHasPermission('dental.lab.write');
  const action = useLabAction();
  const [reasonFor, setReasonFor] = useState<{ c: LabCase; action: 'remake' | 'cancel' } | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [editing, setEditing] = useState<LabCase | null>(null);

  const run = (c: LabCase, a: Exclude<LabAction, 'edit'>, body?: Record<string, unknown>) =>
    action.mutate({ id: c.id, action: a === 'try_in' ? 'try-in' : a, body }, {
      onSuccess: (res) => {
        const charged = a === 'receive' && c.labFeeMinor > 0
          ? res.chargeStatus === 'posted' ? ' · lab fee charged' : res.chargeError ? ` · lab fee not charged: ${res.chargeError}` : ''
          : '';
        toast({ title: `${c.caseNumber}: ${ACTION_DONE[a]}${charged}` });
      },
      onError: (err) => toast({ title: 'Action failed', description: apiError(err), variant: 'destructive' }),
    });

  if (isLoading) return <Skeleton className="h-32 w-full" />;
  if (!cases?.length) return <p className="text-sm text-muted-foreground">No lab cases.</p>;

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Case</TableHead>
            {showPatient && <TableHead>Patient</TableHead>}
            <TableHead>Work</TableHead>
            <TableHead>Lab</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Due</TableHead>
            <TableHead className="text-end">Lab fee</TableHead>
            <TableHead><span className="sr-only">Actions</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {cases.map((c) => {
            const st = LAB_STATUS[c.status] ?? { label: c.status, tone: 'slate' as const };
            const charge = CHARGE_STATUS[c.chargeStatus];
            return (
              <TableRow key={c.id}>
                <TableCell>
                  <button type="button" className="font-mono text-xs underline-offset-2 hover:underline" onClick={() => setDetailId(c.id)}>{c.caseNumber}</button>
                </TableCell>
                {showPatient && (
                  <TableCell>
                    <Link className="hover:underline" href={`/${locale}/patients/${c.patientId}?tab=dental&dentalTab=lab`}>{c.patientName}</Link>
                    <div className="text-xs text-muted-foreground">{c.mrn}</div>
                  </TableCell>
                )}
                <TableCell>
                  <div>{humanize(c.workType)}{c.material ? ` · ${c.material === 'pfm' ? 'PFM' : humanize(c.material)}` : ''}{c.shade ? ` · ${c.shade}` : ''}</div>
                  <div className="text-xs text-muted-foreground">{c.teeth.length ? `Teeth ${teethText(c.teeth, numbering)}` : 'No teeth'}{c.procedureCode ? ` · ${c.procedureCode}` : ''}</div>
                </TableCell>
                <TableCell>{c.vendorName}</TableCell>
                <TableCell>
                  <ToneBadge tone={st.tone}>{st.label}</ToneBadge>
                  {c.statusReason && <div className="mt-0.5 max-w-48 truncate text-xs text-muted-foreground" title={c.statusReason}>{c.statusReason}</div>}
                </TableCell>
                <TableCell className={c.overdue ? 'font-medium text-destructive' : ''}>
                  {dateText(c.dueDate)}{c.overdue && <span className="block text-xs">Overdue</span>}
                </TableCell>
                <TableCell className="text-end">
                  {c.labFeeMinor > 0 ? formatMinor(c.labFeeMinor, c.currency) : '—'}
                  {c.labFeeMinor > 0 && c.chargeStatus !== 'not_posted' && charge && (
                    <div><ToneBadge tone={charge.tone} title={c.chargeError ?? undefined}>{charge.label}</ToneBadge></div>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap justify-end gap-1">
                    {canWrite && c.actions.filter((a): a is Exclude<LabAction, 'edit'> => a !== 'edit').map((a) => (
                      <Button key={a} size="sm" variant={a === 'cancel' || a === 'remake' ? 'ghost' : 'outline'} disabled={action.isPending}
                        onClick={() => (a === 'remake' || a === 'cancel' ? setReasonFor({ c, action: a }) : run(c, a))}>
                        {ACTION_LABEL[a]}
                      </Button>
                    ))}
                    {canWrite && patientId && c.actions.includes('edit') && (
                      <Button size="sm" variant="ghost" onClick={() => setEditing(c)}>Edit</Button>
                    )}
                    <Button size="sm" variant="ghost" asChild aria-label={`Print the lab slip for ${c.caseNumber}`}>
                      <Link href={labSlipHref(locale, c.id)} target="_blank"><Printer className="h-3.5 w-3.5" aria-hidden /></Link>
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      <ReasonDialog
        title={reasonFor ? (reasonFor.action === 'remake' ? `Remake ${reasonFor.c.caseNumber}? A new draft case is opened.` : `Cancel ${reasonFor.c.caseNumber}?`) : ''}
        open={!!reasonFor}
        busy={action.isPending}
        onClose={() => setReasonFor(null)}
        onConfirm={(reason) => { const r = reasonFor; setReasonFor(null); if (r) run(r.c, r.action, { reason }); }}
      />
      <LabCaseDetailDialog id={detailId} numbering={numbering} onClose={() => setDetailId(null)} />
      {patientId && (
        <LabCaseDialog patientId={patientId} numbering={numbering} open={!!editing} existing={editing}
          onOpenChange={(o) => { if (!o) setEditing(null); }} />
      )}
    </>
  );
}

function LabCaseDetailDialog({ id, numbering, onClose }: { id: string | null; numbering: Numbering; onClose: () => void }) {
  const { data: c, isLoading, error } = useLabCase(id);
  return (
    <Dialog open={!!id} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>{c?.caseNumber ?? 'Lab case'}</DialogTitle></DialogHeader>
        {isLoading ? <Skeleton className="h-40 w-full" /> : error || !c ? (
          <p className="text-sm text-destructive">Could not load the case: {apiError(error)}</p>
        ) : (
          <div className="space-y-3 text-sm">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt className="text-muted-foreground">Patient</dt><dd>{c.patientName} · {c.mrn}</dd>
              <dt className="text-muted-foreground">Work</dt><dd>{humanize(c.workType)}{c.teeth.length ? ` · teeth ${teethText(c.teeth, numbering)}` : ''}</dd>
              <dt className="text-muted-foreground">Material / shade</dt><dd>{c.material ? humanize(c.material) : '—'} / {c.shade ?? '—'}</dd>
              <dt className="text-muted-foreground">Lab</dt><dd>{c.vendorName}{c.vendorPhone ? ` · ${c.vendorPhone}` : ''}</dd>
              {c.procedureCode && (<><dt className="text-muted-foreground">Procedure</dt><dd>{c.procedureCode} {c.procedureName}</dd></>)}
              <dt className="text-muted-foreground">Due</dt><dd>{dateText(c.dueDate)}{c.overdue ? ' (overdue)' : ''}</dd>
              {c.instructions && (<><dt className="text-muted-foreground">Instructions</dt><dd className="whitespace-pre-line">{c.instructions}</dd></>)}
              {c.chargeError && (<><dt className="text-muted-foreground">Charge</dt><dd className="text-destructive">{c.chargeError}</dd></>)}
            </dl>
            {c.remakes.length > 0 && (
              <p>Remade as {c.remakes.map((r) => `${r.caseNumber} (${LAB_STATUS[r.status]?.label ?? r.status})`).join(', ')}</p>
            )}
            <div>
              <h4 className="mb-1 font-semibold">History</h4>
              <ol className="space-y-1">
                {c.events.map((e) => (
                  <li key={e.id} className="flex gap-2">
                    <span className="w-36 shrink-0 text-xs text-muted-foreground">{new Date(e.createdAt).toLocaleString()}</span>
                    <span>{LAB_EVENT[e.event] ?? humanize(e.event)}{e.reason ? `: ${e.reason}` : ''}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
