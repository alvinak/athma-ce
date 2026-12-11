'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2, Plus } from 'lucide-react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import { useCreatePerioExam, usePerioComparison, usePerioExam, usePerioExamAction, usePerioExams } from '../../hooks/use-dental';
import { apiError } from '../../lib/format';
import { useHasPermission } from '../../lib/permissions';
import type { PerioExam, SiteChange } from '../../types';
import { siteKey, siteLabel } from './perio-layout';
import { PerioGrid } from './PerioGrid';

const DEFAULT_ALERT_MM = 5;
const SAVE_TEXT = { saved: 'All changes saved', saving: 'Saving…', unsaved: 'Unsaved changes', error: 'Not saved: it will be sent again with your next change' } as const;

const dateText = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

function ChangeList({ title, items, tone }: { title: string; items: SiteChange[]; tone: string }) {
  return (
    <div>
      <h4 className={`mb-1 text-sm font-medium ${tone}`}>{title} ({items.length})</h4>
      {items.length === 0 ? <p className="text-xs text-muted-foreground">None</p> : (
        <ul className="flex flex-wrap gap-1">
          {items.map((c) => (
            <li key={siteKey(c.tooth, c.site)} className="rounded border px-1.5 py-0.5 text-xs tabular-nums">
              {c.tooth} {siteLabel(c.tooth, c.site)}: {c.delta > 0 ? '+' : ''}{c.delta} mm
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Perio exams for one patient: list, entry grid, finalise and comparison. */
export function PerioView({ patientId, encounterId }: { patientId: string; encounterId?: string }) {
  const { toast } = useToast();
  const canWrite = useHasPermission('dental.perio.write');
  const { data: exams = [], isLoading } = usePerioExams(patientId);
  const [selected, setSelected] = useState<string | null>(null);
  const [compareWith, setCompareWith] = useState('');
  const [saveState, setSaveState] = useState<keyof typeof SAVE_TEXT | null>(null);
  const [confirm, setConfirm] = useState<'finalize' | 'delete' | null>(null);
  const create = useCreatePerioExam(patientId);
  const action = usePerioExamAction(patientId);

  const sorted = useMemo(() => [...exams].sort((a, b) => b.examDate.localeCompare(a.examDate)), [exams]);
  useEffect(() => {
    if (!selected && sorted[0]) setSelected(sorted[0].id);
    if (selected && sorted.length && !sorted.some((e) => e.id === selected)) setSelected(sorted[0]?.id ?? null);
  }, [sorted, selected]);

  const { data: exam, isLoading: examLoading } = usePerioExam(selected);
  const { data: comparison } = usePerioComparison(patientId, compareWith, selected ?? '');
  const deltas = useMemo(() => {
    if (!comparison) return undefined;
    return new Map([...comparison.worse, ...comparison.better].map((c) => [siteKey(c.tooth, c.site), c.delta]));
  }, [comparison]);

  const alertMm = exam?.summary.pocketAlertMm ?? DEFAULT_ALERT_MM;
  const older = sorted.filter((e) => e.id !== selected && exam && e.examDate <= exam.examDate);

  const startExam = async () => {
    try {
      const created = await create.mutateAsync();
      setSelected(created.id);
      setCompareWith('');
    } catch (err) {
      toast({ title: 'Could not start the exam', description: apiError(err), variant: 'destructive' });
    }
  };

  const runAction = async () => {
    if (!exam || !confirm) return;
    try {
      await action.mutateAsync({ id: exam.id, action: confirm });
      toast({ title: confirm === 'finalize' ? 'Exam finalised' : 'Draft deleted' });
      if (confirm === 'delete') setSelected(null);
    } catch (err) {
      toast({ title: 'Action failed', description: apiError(err), variant: 'destructive' });
    } finally {
      setConfirm(null);
    }
  };

  if (isLoading) return <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin" /></div>;

  const hasDraft = exams.some((e: PerioExam) => e.status === 'draft');

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <CardTitle className="text-base">Periodontal chart</CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          {sorted.length > 0 && (
            <Select value={selected ?? ''} onValueChange={(v) => { setSelected(v); setCompareWith(''); }}>
              <SelectTrigger className="h-8 w-[220px]" aria-label="Exam"><SelectValue placeholder="Choose an exam" /></SelectTrigger>
              <SelectContent>
                {sorted.map((e) => (
                  <SelectItem key={e.id} value={e.id}>{dateText(e.examDate)} · {e.status === 'final' ? 'Final' : 'Draft'}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {older.length > 0 && (
            <Select value={compareWith || 'none'} onValueChange={(v) => setCompareWith(v === 'none' ? '' : v)}>
              <SelectTrigger className="h-8 w-[200px]" aria-label="Compare with"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No comparison</SelectItem>
                {older.map((e) => <SelectItem key={e.id} value={e.id}>Compare with {dateText(e.examDate)}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          {canWrite && (
            <Button size="sm" onClick={() => void startExam()} disabled={create.isPending || hasDraft}
              title={hasDraft ? 'Finish or delete the open draft first' : undefined}>
              <Plus className="me-1 h-4 w-4" />New exam
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {!sorted.length && <p className="py-8 text-center text-sm text-muted-foreground">No perio exams recorded yet.</p>}
        {selected && examLoading && <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin" /></div>}
        {exam && (
          <>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <Badge variant={exam.status === 'final' ? 'default' : 'secondary'}>{exam.status === 'final' ? 'Final' : 'Draft'}</Badge>
              <span className="text-muted-foreground">Exam of {dateText(exam.examDate)}{exam.finalizedAt ? `, finalised ${dateText(exam.finalizedAt)}` : ''}</span>
              {exam.status === 'draft' && saveState && <span className="text-xs text-muted-foreground" aria-live="polite">{SAVE_TEXT[saveState]}</span>}
              {exam.status === 'draft' && canWrite && (
                <div className="ms-auto flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setConfirm('delete')}>Delete draft</Button>
                  <Button size="sm" onClick={() => setConfirm('finalize')} disabled={saveState === 'saving' || saveState === 'unsaved' || saveState === 'error'}>Finalise</Button>
                </div>
              )}
            </div>

            {comparison && (
              <div className="grid gap-3 rounded-lg border bg-muted/30 p-3 md:grid-cols-2">
                <p className="text-xs text-muted-foreground md:col-span-2">
                  Sites that changed by 2 mm or more since {dateText(comparison.from.examDate)}. They are ringed in the grid: red for loss, green for gain.
                </p>
                <ChangeList title="Worse" items={comparison.worse} tone="text-red-700 dark:text-red-400" />
                <ChangeList title="Better" items={comparison.better} tone="text-emerald-700 dark:text-emerald-400" />
              </div>
            )}

            <PerioGrid
              key={exam.id}
              exam={exam}
              patientId={patientId}
              alertMm={alertMm}
              readOnly={exam.status === 'final' || !canWrite}
              deltas={deltas}
              onSaveState={setSaveState}
            />
            {encounterId && exam.encounterId && exam.encounterId !== encounterId && (
              <p className="text-xs text-muted-foreground">This exam was recorded in another encounter.</p>
            )}
          </>
        )}
      </CardContent>

      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === 'finalize' ? 'Finalise this exam?' : 'Delete this draft?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === 'finalize'
                ? 'A finalised exam can no longer be changed. Start a new exam to record later findings.'
                : 'All depths and findings in this draft will be removed.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void runAction()}>{confirm === 'finalize' ? 'Finalise' : 'Delete'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
