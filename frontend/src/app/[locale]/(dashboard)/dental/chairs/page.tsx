'use client';

import { Settings } from 'lucide-react';
import { PageHeader } from '@/components/ui/page-header';
import { ChairSettings } from '@/plugins/dental/components/scheduling/ChairSettings';
import { useHasPermission } from '@/plugins/dental/lib/permissions';

/** Dental chairs: hours, emergency holds and maintenance. */
export default function DentalChairsPage() {
  const canRead = useHasPermission('dental.schedule.read');
  return (
    <div className="space-y-6 page-transition">
      <PageHeader title="Dental chairs" subtitle="Chairs, opening hours, emergency holds and maintenance" icon={Settings} />
      {canRead ? <ChairSettings /> : <p className="text-sm text-muted-foreground">You do not have permission to see chairs.</p>}
    </div>
  );
}
