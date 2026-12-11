'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { usePatientLabCases } from '../../hooks/use-dental';
import { apiError } from '../../lib/format';
import { useHasPermission } from '../../lib/permissions';
import type { Numbering } from '../../lib/rules/tooth-numbering';
import { LabCaseDialog } from './LabCaseDialog';
import { LabCaseTable } from './LabCaseTable';

/** The patient's lab cases (the "Lab" sub-tab). */
export function LabCasesView({ patientId, numbering }: { patientId: string; numbering: Numbering }) {
  const canWrite = useHasPermission('dental.lab.write');
  const { data, isLoading, error } = usePatientLabCases(patientId);
  const [creating, setCreating] = useState(false);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Lab cases</h3>
        {canWrite && <Button size="sm" onClick={() => setCreating(true)}>New lab case</Button>}
      </div>
      {error ? <p className="text-sm text-destructive">Could not load lab cases: {apiError(error)}</p> : (
        <LabCaseTable cases={data} isLoading={isLoading} numbering={numbering} patientId={patientId} />
      )}
      {canWrite && <LabCaseDialog patientId={patientId} numbering={numbering} open={creating} onOpenChange={setCreating} />}
    </div>
  );
}
