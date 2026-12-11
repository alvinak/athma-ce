'use client';

import { useState } from 'react';
import { CalendarClock, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { ChairBoard } from '@/plugins/dental/components/scheduling/ChairBoard';
import { BookVisitDialog } from '@/plugins/dental/components/scheduling/BookVisitDialog';
import { addDays } from '@/plugins/dental/components/scheduling/schedule-style';
import { useHasPermission } from '@/plugins/dental/lib/permissions';
import { zonedParts } from '@/plugins/dental/lib/rules/scheduling';

const localToday = () => zonedParts(Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone).date;

/** The dental chair board: one facility day, one column per chair. */
export default function DentalChairBoardPage() {
  const canRead = useHasPermission('dental.board.read');
  const canBook = useHasPermission('dental.schedule.book');
  const canUpdate = useHasPermission('dental.board.update');
  const canManage = useHasPermission('dental.schedule.manage');
  const [date, setDate] = useState(localToday);
  const [booking, setBooking] = useState(false);

  return (
    <div className="space-y-6 page-transition">
      <PageHeader title="Chair board" subtitle="Today's chairs: who is booked, checked in and in the chair" icon={CalendarClock}
        actions={canBook ? <Button onClick={() => setBooking(true)}><Plus className="me-1 h-4 w-4" />Book visit</Button> : undefined} />
      {!canRead ? <p className="text-sm text-muted-foreground">You do not have permission to see the chair board.</p> : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="icon" aria-label="Previous day" onClick={() => setDate(addDays(date, -1))}>
              <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
            </Button>
            <Input type="date" aria-label="Board date" className="w-44" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
            <Button variant="outline" size="icon" aria-label="Next day" onClick={() => setDate(addDays(date, 1))}>
              <ChevronRight className="h-4 w-4 rtl:rotate-180" />
            </Button>
            <Button variant="ghost" onClick={() => setDate(localToday())}>Today</Button>
          </div>
          <ChairBoard date={date} canBook={canBook} canUpdate={canUpdate} canManage={canManage} />
        </>
      )}
      <BookVisitDialog open={booking} onOpenChange={setBooking} defaults={{ date }} />
    </div>
  );
}
