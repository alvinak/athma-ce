'use client';

import { useState } from 'react';
import { FlaskConical, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { ListPagination } from '@/components/ui/list-pagination';
import { PageHeader } from '@/components/ui/page-header';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { LabCaseTable } from '@/plugins/dental/components/lab/LabCaseTable';
import { LabVendors } from '@/plugins/dental/components/lab/LabVendors';
import { LAB_STATUS } from '@/plugins/dental/components/lab/lab-style';
import { useLabVendors, useLabWorklist } from '@/plugins/dental/hooks/use-dental';
import { apiError } from '@/plugins/dental/lib/format';
import { useHasPermission } from '@/plugins/dental/lib/permissions';

const PAGE_SIZE = 25;
const STATUS_FILTERS = ['open', 'all', 'draft', 'sent', 'received', 'tried_in', 'fitted', 'remade', 'cancelled'];

/** Every lab case of the tenant: what is at the lab, overdue, waiting to be fitted; and the labs themselves. */
export default function DentalLabCasesPage() {
  const canRead = useHasPermission('dental.lab.read');
  const [status, setStatus] = useState('open');
  const [vendorId, setVendorId] = useState('all');
  const [overdue, setOverdue] = useState(false);
  const [searchText, setSearchText] = useState('');
  const search = useDebouncedValue(searchText.trim(), 300);
  const [page, setPage] = useState(1);
  const { data: vendors = [] } = useLabVendors();
  const { data, isLoading, error } = useLabWorklist({
    status, vendorId: vendorId === 'all' ? undefined : vendorId, overdue, search: search || undefined, page, limit: PAGE_SIZE,
  });

  return (
    <div className="space-y-6 page-transition">
      <PageHeader title="Lab cases" subtitle="Work at dental laboratories: due dates, receipt and fitting" icon={FlaskConical} />
      {!canRead ? <p className="text-sm text-muted-foreground">You do not have permission to see lab cases.</p> : (
        <Tabs defaultValue="cases">
          <TabsList>
            <TabsTrigger value="cases">Cases</TabsTrigger>
            <TabsTrigger value="labs">Labs</TabsTrigger>
          </TabsList>
          <TabsContent value="cases" className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative min-w-60 flex-1">
                <Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden />
                <Input className="ps-8" aria-label="Search lab cases" placeholder="Patient name, MRN or case number" value={searchText}
                  onChange={(e) => { setSearchText(e.target.value); setPage(1); }} />
              </div>
              <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
                <SelectTrigger className="w-44" aria-label="Status"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STATUS_FILTERS.map((s) => (
                    <SelectItem key={s} value={s}>{s === 'open' ? 'Open (not fitted)' : s === 'all' ? 'All statuses' : LAB_STATUS[s]?.label ?? s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={vendorId} onValueChange={(v) => { setVendorId(v); setPage(1); }}>
                <SelectTrigger className="w-56" aria-label="Lab"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All labs</SelectItem>
                  {vendors.map((v) => <SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={overdue} onCheckedChange={(v) => { setOverdue(v); setPage(1); }} aria-label="Overdue only" />Overdue only
              </label>
            </div>
            {error ? <p className="text-sm text-destructive">Could not load lab cases: {apiError(error)}</p> : (
              <LabCaseTable cases={data?.items} isLoading={isLoading} numbering="FDI" showPatient />
            )}
            <ListPagination page={page} pageSize={PAGE_SIZE} total={data?.total ?? 0} onPageChange={setPage} itemLabel="lab cases" />
          </TabsContent>
          <TabsContent value="labs"><LabVendors /></TabsContent>
        </Tabs>
      )}
    </div>
  );
}
