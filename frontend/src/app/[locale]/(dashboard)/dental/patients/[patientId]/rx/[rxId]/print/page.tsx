'use client';

import { useParams } from 'next/navigation';
import { RxPrint } from '@/plugins/dental/components/rx/RxPrint';

export default function DentalRxPrintPage() {
  const { patientId, rxId } = useParams() as { patientId: string; rxId: string };
  return <RxPrint patientId={patientId} rxId={rxId} />;
}
