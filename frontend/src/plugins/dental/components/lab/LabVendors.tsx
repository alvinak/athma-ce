'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/components/ui/use-toast';
import { useLabVendors, useSaveLabVendor } from '../../hooks/use-dental';
import { apiError } from '../../lib/format';
import { useHasPermission } from '../../lib/permissions';
import type { LabVendor } from '../../types';

/** Dental labs: name, contact and usual turnaround (which sets the due date when a case is sent). */
export function LabVendors() {
  const canWrite = useHasPermission('dental.lab.write');
  const { data, isLoading, error } = useLabVendors(true);
  const [editing, setEditing] = useState<LabVendor | 'new' | null>(null);
  if (isLoading) return <Skeleton className="h-32 w-full" />;
  if (error) return <p className="text-sm text-destructive">Could not load labs: {apiError(error)}</p>;
  return (
    <div className="space-y-3">
      {canWrite && <div className="flex justify-end"><Button size="sm" onClick={() => setEditing('new')}>Add lab</Button></div>}
      {!data?.length ? <p className="text-sm text-muted-foreground">No labs yet.</p> : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Lab</TableHead>
              <TableHead>Contact</TableHead>
              <TableHead className="text-end">Turnaround</TableHead>
              <TableHead className="text-end">At the lab now</TableHead>
              <TableHead><span className="sr-only">Edit</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.map((v) => (
              <TableRow key={v.id} className={v.active ? '' : 'text-muted-foreground'}>
                <TableCell className="font-medium">{v.name}{!v.active && ' (inactive)'}</TableCell>
                <TableCell className="text-sm">{[v.contactName, v.phone, v.email].filter(Boolean).join(' · ') || '—'}</TableCell>
                <TableCell className="text-end">{v.turnaroundDays} days</TableCell>
                <TableCell className="text-end">{Number(v.openCases)}</TableCell>
                <TableCell className="text-end">{canWrite && <Button size="sm" variant="ghost" onClick={() => setEditing(v)}>Edit</Button>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <VendorDialog vendor={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function VendorDialog({ vendor, onClose }: { vendor: LabVendor | 'new' | null; onClose: () => void }) {
  const { toast } = useToast();
  const save = useSaveLabVendor();
  const existing = vendor && vendor !== 'new' ? vendor : null;
  const [form, setForm] = useState({ name: '', contactName: '', phone: '', email: '', address: '', turnaroundDays: '7', active: true });
  useEffect(() => {
    if (!vendor) return;
    setForm({
      name: existing?.name ?? '', contactName: existing?.contactName ?? '', phone: existing?.phone ?? '', email: existing?.email ?? '',
      address: existing?.address ?? '', turnaroundDays: String(existing?.turnaroundDays ?? 7), active: existing?.active ?? true,
    });
  }, [vendor, existing]);
  const days = Number(form.turnaroundDays);
  const valid = form.name.trim() && Number.isInteger(days) && days >= 1 && days <= 90;
  const field = (k: 'name' | 'contactName' | 'phone' | 'email' | 'address', label: string) => (
    <div className="space-y-1">
      <Label htmlFor={`vendor-${k}`}>{label}</Label>
      <Input id={`vendor-${k}`} value={form[k]} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} />
    </div>
  );
  const submit = async () => {
    try {
      await save.mutateAsync({
        id: existing?.id,
        vendor: {
          name: form.name.trim(), contactName: form.contactName.trim() || null, phone: form.phone.trim() || null,
          email: form.email.trim() || null, address: form.address.trim() || null, turnaroundDays: days, active: form.active,
        },
      });
      toast({ title: 'Lab saved' });
      onClose();
    } catch (err) {
      toast({ title: 'Lab not saved', description: apiError(err), variant: 'destructive' });
    }
  };
  return (
    <Dialog open={!!vendor} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{existing ? `Edit ${existing.name}` : 'Add lab'}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {field('name', 'Name')}
          {field('contactName', 'Contact person')}
          {field('phone', 'Phone')}
          {field('email', 'Email')}
          <div className="sm:col-span-2">{field('address', 'Address')}</div>
          <div className="space-y-1">
            <Label htmlFor="vendor-days">Turnaround (days, 1–90)</Label>
            <Input id="vendor-days" inputMode="numeric" value={form.turnaroundDays} onChange={(e) => setForm((f) => ({ ...f, turnaroundDays: e.target.value }))} />
          </div>
          {existing && (
            <label className="flex items-center gap-2 self-end text-sm">
              <Switch checked={form.active} onCheckedChange={(v) => setForm((f) => ({ ...f, active: v }))} />Active
            </label>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!valid || save.isPending} onClick={() => void submit()}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
