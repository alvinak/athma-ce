'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Plus, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { ToneBadge, type BadgeTone } from '@/components/ui/tone-badge';
import { useToast } from '@/components/ui/use-toast';
import { usePatientAlerts, useDentalReference, useReviewAlerts, useSaveAlert } from '../hooks/use-dental';
import { useHasPermission } from '../lib/permissions';
import { apiError } from '../lib/format';
import type { AlertSeverity, MedicalAlert } from '../types';

export const SEVERITY_TONE: Record<AlertSeverity, BadgeTone> = { critical: 'red', caution: 'amber', info: 'slate' };

/** One-line banner of active critical and caution alerts, for the top of dental screens. */
export function MedicalAlertBanner({ patientId }: { patientId: string }) {
  const { data } = usePatientAlerts(patientId);
  const shown = (data?.alerts ?? []).filter((a) => a.active && a.severity !== 'info');
  if (!shown.length) return null;
  const critical = shown.some((a) => a.severity === 'critical');
  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
        critical ? 'border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100'
          : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100'
      }`}
    >
      <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden />
      <span className="font-medium">Medical alerts:</span>
      {shown.map((a) => (
        <ToneBadge key={a.id} tone={SEVERITY_TONE[a.severity]} title={a.note ?? undefined}>
          {a.label}
        </ToneBadge>
      ))}
    </div>
  );
}

function AlertRow({ alert, canWrite, onSave, saving }: {
  alert: MedicalAlert;
  canWrite: boolean;
  saving: boolean;
  onSave: (patch: { severity?: string; note?: string | null; active?: boolean }) => void;
}) {
  return (
    <li className={`flex flex-wrap items-start gap-3 py-3 ${alert.active ? '' : 'opacity-60'}`}>
      <ToneBadge tone={SEVERITY_TONE[alert.severity]} className="capitalize">{alert.severity}</ToneBadge>
      <div className="min-w-0 flex-1">
        <div className="font-medium">{alert.label}</div>
        {alert.note && <div className="text-sm text-muted-foreground">{alert.note}</div>}
        <div className="text-xs text-muted-foreground">Updated {new Date(alert.updatedAt).toLocaleDateString()}</div>
      </div>
      {canWrite && (
        <div className="flex items-center gap-2">
          <Select value={alert.severity} onValueChange={(v) => onSave({ severity: v })} disabled={saving}>
            <SelectTrigger className="h-8 w-[110px]" aria-label={`Severity of ${alert.label}`}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="critical">Critical</SelectItem>
              <SelectItem value="caution">Caution</SelectItem>
              <SelectItem value="info">Info</SelectItem>
            </SelectContent>
          </Select>
          <Button size="sm" variant="outline" disabled={saving} onClick={() => onSave({ active: !alert.active })}>
            {alert.active ? 'Resolve' : 'Reactivate'}
          </Button>
        </div>
      )}
    </li>
  );
}

/** Full alert list with add, edit, resolve and "reviewed with patient". */
export function MedicalAlertsCard({ patientId }: { patientId: string }) {
  const { toast } = useToast();
  const { data, isLoading, error } = usePatientAlerts(patientId);
  const { data: reference } = useDentalReference();
  const save = useSaveAlert(patientId);
  const review = useReviewAlerts(patientId);
  const canWrite = useHasPermission('dental.alert.write');
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');

  const existing = useMemo(() => new Set((data?.alerts ?? []).map((a) => a.code)), [data]);
  const options = (reference?.alerts ?? []).filter((d) => !existing.has(d.code) || d.code === 'other');

  const run = (fn: () => Promise<unknown>, ok: string) =>
    fn().then(() => toast({ title: ok })).catch((err) => toast({ title: 'Could not save', description: apiError(err), variant: 'destructive' }));

  const add = () => {
    if (!code) return;
    void run(() => save.mutateAsync({ code, note: note.trim() || null }), 'Alert added').then(() => { setCode(''); setNote(''); });
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2 text-base"><AlertTriangle className="h-4 w-4" aria-hidden />Medical alerts</CardTitle>
          <CardDescription>
            {data?.lastReview
              ? `Last reviewed ${new Date(data.lastReview.reviewedAt).toLocaleString()}`
              : 'Not yet reviewed with the patient'}
          </CardDescription>
        </div>
        {canWrite && (
          <Button size="sm" variant="outline" disabled={review.isPending}
            onClick={() => void run(() => review.mutateAsync(undefined), 'Review recorded')}>
            <CheckCircle2 className="h-4 w-4 mr-2" aria-hidden />Reviewed with patient
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? (
          <Skeleton className="h-20 w-full" />
        ) : error ? (
          <p className="text-sm text-destructive">Could not load alerts: {apiError(error)}</p>
        ) : (data?.alerts.length ?? 0) === 0 ? (
          <p className="text-sm text-muted-foreground">No medical alerts recorded.</p>
        ) : (
          <ul className="divide-y">
            {data!.alerts.map((a) => (
              <AlertRow key={a.id} alert={a} canWrite={canWrite} saving={save.isPending}
                onSave={(patch) => void run(() => save.mutateAsync({ id: a.id, code: a.code, note: a.note, ...patch }), 'Alert updated')} />
            ))}
          </ul>
        )}

        {canWrite && (
          <div className="flex flex-wrap items-end gap-2 border-t pt-4">
            <div className="w-[260px]">
              <Select value={code} onValueChange={setCode}>
                <SelectTrigger aria-label="Alert to add"><SelectValue placeholder="Add an alert…" /></SelectTrigger>
                <SelectContent>
                  {options.map((d) => <SelectItem key={d.code} value={d.code}>{d.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <Input className="min-w-[200px] flex-1" placeholder={code === 'other' ? 'Describe the alert (required)' : 'Note (optional), e.g. drug and dose'}
              value={note} onChange={(e) => setNote(e.target.value)} aria-label="Alert note" />
            <Button onClick={add} disabled={!code || save.isPending || (code === 'other' && !note.trim())}>
              <Plus className="h-4 w-4 mr-2" aria-hidden />Add
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
