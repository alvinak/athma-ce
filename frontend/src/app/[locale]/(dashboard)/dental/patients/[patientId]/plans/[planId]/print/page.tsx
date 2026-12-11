'use client';

import { Suspense } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { PlanPrint } from '@/plugins/dental/components/plans/PlanPrint';

function PrintInner() {
  const { patientId, planId } = useParams() as { patientId: string; planId: string };
  const search = useSearchParams();
  return <PlanPrint patientId={patientId} planId={planId} numbering={search.get('numbering') ?? undefined} />;
}

export default function DentalPlanPrintPage() {
  return (
    <Suspense fallback={null}>
      <PrintInner />
    </Suspense>
  );
}
