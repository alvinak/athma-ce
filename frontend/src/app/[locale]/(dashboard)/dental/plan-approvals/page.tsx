'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { FileCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { usePendingPlans } from '@/plugins/dental/hooks/use-dental';
import { formatMinor } from '@/plugins/dental/lib/format';
import { useHasPermission } from '@/plugins/dental/lib/permissions';

/** Treatment plans waiting for specialist approval (over the configured estimate threshold). */
export default function DentalPlanApprovalsPage() {
  const { locale } = useParams() as { locale: string };
  const canApprove = useHasPermission('dental.plan.approve');
  const { data: plans, isLoading } = usePendingPlans(canApprove);

  return (
    <div className="space-y-4">
      <PageHeader title="Treatment plan approvals" subtitle="Plans whose estimate is over the specialist-approval threshold" icon={FileCheck} />
      {!canApprove ? (
        <p className="text-sm text-muted-foreground">You do not have permission to approve treatment plans.</p>
      ) : isLoading ? <Skeleton className="h-32 w-full" /> : !plans?.length ? (
        <p className="text-sm text-muted-foreground">No plans are waiting for approval.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Patient</TableHead>
              <TableHead>Plan</TableHead>
              <TableHead className="text-end">Estimate</TableHead>
              <TableHead>Submitted</TableHead>
              <TableHead><span className="sr-only">Open</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {plans.map((p) => (
              <TableRow key={p.id}>
                <TableCell><div className="font-medium">{p.patientName}</div><div className="text-xs text-muted-foreground">{p.mrn}</div></TableCell>
                <TableCell>{p.title} <span className="text-xs text-muted-foreground">v{p.version}</span></TableCell>
                <TableCell className="text-end tabular-nums">
                  {p.totalMinMinor === p.totalMaxMinor ? formatMinor(p.totalMaxMinor, p.currency) : `${formatMinor(p.totalMinMinor, p.currency)} – ${formatMinor(p.totalMaxMinor, p.currency)}`}
                </TableCell>
                <TableCell className="whitespace-nowrap text-sm">{p.submittedAt ? new Date(p.submittedAt).toLocaleString() : '—'}</TableCell>
                <TableCell className="text-end">
                  <Button size="sm" variant="outline" asChild><Link href={`/${locale}/patients/${p.patientId}?tab=dental&dentalTab=plans`}>Review</Link></Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
