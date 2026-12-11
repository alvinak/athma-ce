'use client';

import { Suspense } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { ChartPrint } from '@/plugins/dental/components/odontogram/ChartPrint';

function PrintInner() {
  const { patientId } = useParams() as { patientId: string };
  const search = useSearchParams();
  return <ChartPrint patientId={patientId} numbering={search.get('numbering') ?? undefined} asOfDate={search.get('asOf') ?? undefined} />;
}

export default function DentalChartPrintPage() {
  return (
    <Suspense fallback={null}>
      <PrintInner />
    </Suspense>
  );
}
