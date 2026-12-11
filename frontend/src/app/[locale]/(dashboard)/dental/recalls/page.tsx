'use client';

import { Bell } from 'lucide-react';
import { PageHeader } from '@/components/ui/page-header';
import { RecallsView } from '@/plugins/dental/components/scheduling/RecallsView';
import { useHasPermission } from '@/plugins/dental/lib/permissions';

/** Patients due back for hygiene, perio maintenance, exams and reviews. */
export default function DentalRecallsPage() {
  const canRead = useHasPermission('dental.schedule.read');
  return (
    <div className="space-y-6 page-transition">
      <PageHeader title="Recalls" subtitle="Who is due back, who has been contacted, and who is booked" icon={Bell} />
      {canRead ? <RecallsView /> : <p className="text-sm text-muted-foreground">You do not have permission to see recalls.</p>}
    </div>
  );
}
