'use client';

import { Timer } from 'lucide-react';
import { PageHeader } from '@/components/ui/page-header';
import { WaitlistView } from '@/plugins/dental/components/scheduling/WaitlistView';
import { useHasPermission } from '@/plugins/dental/lib/permissions';

/** Patients waiting for an earlier or better dental slot. */
export default function DentalWaitlistPage() {
  const canRead = useHasPermission('dental.schedule.read');
  return (
    <div className="space-y-6 page-transition">
      <PageHeader title="Dental waitlist" subtitle="Patients to call when a chair frees up" icon={Timer} />
      {canRead ? <WaitlistView /> : <p className="text-sm text-muted-foreground">You do not have permission to see the waitlist.</p>}
    </div>
  );
}
