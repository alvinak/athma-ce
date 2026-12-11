'use client';

import { useState } from 'react';
import { BookOpen, Pencil, Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ListPagination } from '@/components/ui/list-pagination';
import { PageHeader } from '@/components/ui/page-header';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { ToneBadge } from '@/components/ui/tone-badge';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { CatalogItemSheet, labelize } from '@/plugins/dental/components/CatalogItemSheet';
import { useDentalCatalog, useDentalReference } from '@/plugins/dental/hooks/use-dental';
import { formatMinor } from '@/plugins/dental/lib/format';
import { useHasPermission } from '@/plugins/dental/lib/permissions';
import type { CatalogItem } from '@/plugins/dental/types';

const PAGE_SIZE = 25;

export default function DentalCatalogPage() {
  const [searchText, setSearchText] = useState('');
  const [category, setCategory] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<CatalogItem | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const search = useDebouncedValue(searchText.trim(), 300);
  const canWrite = useHasPermission('dental.catalog.write');
  const { data: reference } = useDentalReference();
  const { data, isLoading, error } = useDentalCatalog({
    search: search || undefined, category: category || undefined, includeInactive, page, limit: PAGE_SIZE,
  });
  const items = data?.data ?? [];
  const open = (item: CatalogItem | null) => { setEditing(item); setSheetOpen(true); };

  return (
    <div className="space-y-6 page-transition">
      <PageHeader
        title="Dental procedure catalogue"
        subtitle="Procedures, prices and chair times used for charting, plans and booking"
        icon={BookOpen}
        actions={canWrite ? <Button onClick={() => open(null)}><Plus className="h-4 w-4 mr-2" />Add procedure</Button> : undefined}
      />

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input className="pl-9" placeholder="Search by code or name" aria-label="Search procedures" value={searchText}
            onChange={(e) => { setSearchText(e.target.value); setPage(1); }} />
        </div>
        <Select value={category || 'all'} onValueChange={(v) => { setCategory(v === 'all' ? '' : v); setPage(1); }}>
          <SelectTrigger className="w-[180px]" aria-label="Category"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {(reference?.categories ?? []).map((c) => <SelectItem key={c} value={c}>{labelize(c)}</SelectItem>)}
          </SelectContent>
        </Select>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={includeInactive} onCheckedChange={(v) => { setIncludeInactive(v); setPage(1); }} aria-label="Show inactive" />
          Show inactive
        </label>
      </div>

      {isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : error ? (
        <p className="text-sm text-destructive">Could not load the catalogue.</p>
      ) : items.length === 0 ? (
        <div className="flex h-48 items-center justify-center rounded-lg border bg-muted/20 text-muted-foreground">
          No procedures match the current filters
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="p-3 text-left font-medium">Code</th>
                <th className="p-3 text-left font-medium">Procedure</th>
                <th className="p-3 text-left font-medium">Category</th>
                <th className="p-3 text-left font-medium">Charted against</th>
                <th className="p-3 text-right font-medium">Chair time</th>
                <th className="p-3 text-right font-medium">List price</th>
                <th className="p-3 text-left font-medium">Flags</th>
                {canWrite && <th className="w-12 p-3"><span className="sr-only">Edit</span></th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((it) => (
                <tr key={it.id} className={`hover:bg-muted/30 ${it.active ? '' : 'opacity-60'}`}>
                  <td className="p-3 font-mono text-xs">{it.code}</td>
                  <td className="p-3 font-medium">{it.name}</td>
                  <td className="p-3">{labelize(it.category)}</td>
                  <td className="p-3 text-muted-foreground">{labelize(it.toothScope)}</td>
                  <td className="p-3 text-right tabular-nums">
                    {it.prepMinutes + it.baseMinutes + it.cleanupMinutes} min
                    {it.perToothMinutes > 0 && <span className="text-muted-foreground"> +{it.perToothMinutes}/tooth</span>}
                  </td>
                  <td className="p-3 text-right tabular-nums">{formatMinor(it.listPriceMinor, it.currency)}</td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-1">
                      {it.requiresLab && <ToneBadge tone="violet">Lab</ToneBadge>}
                      {it.requiresLotCapture && <ToneBadge tone="teal">Lot</ToneBadge>}
                      {it.consentTemplateCode && <ToneBadge tone="amber">Consent</ToneBadge>}
                      {!it.active && <ToneBadge tone="slate">Inactive</ToneBadge>}
                    </div>
                  </td>
                  {canWrite && (
                    <td className="p-3">
                      <Button size="icon" variant="ghost" onClick={() => open(it)} aria-label={`Edit ${it.code}`}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ListPagination page={page} pageSize={PAGE_SIZE} total={data?.pagination.total ?? 0} onPageChange={setPage} itemLabel="procedures" />

      <CatalogItemSheet open={sheetOpen} item={editing} categories={reference?.categories ?? []} onOpenChange={setSheetOpen} />
    </div>
  );
}
