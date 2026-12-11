'use client';

import { useParams } from 'next/navigation';
import { LabSlipPrint } from '@/plugins/dental/components/lab/LabSlipPrint';

export default function DentalLabSlipPage() {
  const { caseId } = useParams() as { caseId: string };
  return <LabSlipPrint caseId={caseId} />;
}
