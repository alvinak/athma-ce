'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/use-toast';
import { useSaveCatalogItem } from '../hooks/use-dental';
import type { CatalogItem } from '../types';

export const TOOTH_SCOPES = ['tooth', 'surface', 'quadrant', 'arch', 'mouth', 'multi_tooth'] as const;
export const labelize = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

type Draft = {
  code: string; name: string; category: string; toothScope: string; externalCode: string; billingCode: string;
  price: string; currency: string; prepMinutes: string; baseMinutes: string; perToothMinutes: string; cleanupMinutes: string;
  requiresLab: boolean; requiresLotCapture: boolean; active: boolean;
};

function toDraft(item: CatalogItem | null): Draft {
  return {
    code: item?.code ?? '', name: item?.name ?? '', category: item?.category ?? 'restorative', toothScope: item?.toothScope ?? 'tooth',
    externalCode: item?.externalCode ?? '', billingCode: item?.billingCode ?? '',
    price: item?.listPriceMinor != null ? (item.listPriceMinor / 100).toFixed(2) : '', currency: item?.currency ?? 'INR',
    prepMinutes: String(item?.prepMinutes ?? 0), baseMinutes: String(item?.baseMinutes ?? 30),
    perToothMinutes: String(item?.perToothMinutes ?? 0), cleanupMinutes: String(item?.cleanupMinutes ?? 10),
    requiresLab: item?.requiresLab ?? false, requiresLotCapture: item?.requiresLotCapture ?? false, active: item?.active ?? true,
  };
}

export function CatalogItemSheet({ open, item, categories, onOpenChange }: {
  open: boolean;
  item: CatalogItem | null;
  categories: string[];
  onOpenChange: (open: boolean) => void;
}) {
  const { toast } = useToast();
  const save = useSaveCatalogItem();
  const [d, setD] = useState<Draft>(toDraft(item));
  useEffect(() => { if (open) setD(toDraft(item)); }, [open, item]);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((prev) => ({ ...prev, [k]: v }));

  const submit = async () => {
    const price = d.price.trim() === '' ? null : Math.round(Number(d.price) * 100);
    if (price !== null && (!Number.isFinite(price) || price < 0)) {
      toast({ title: 'Price must be a positive number', variant: 'destructive' });
      return;
    }
    try {
      await save.mutateAsync({
        id: item?.id,
        item: {
          code: d.code.trim(), name: d.name.trim(), category: d.category, toothScope: d.toothScope,
          requiresSurfaces: d.toothScope === 'surface',
          externalCode: d.externalCode.trim() || null, billingCode: d.billingCode.trim() || null,
          listPriceMinor: price, currency: d.currency.trim().toUpperCase() || null,
          prepMinutes: Number(d.prepMinutes), baseMinutes: Number(d.baseMinutes),
          perToothMinutes: Number(d.perToothMinutes), cleanupMinutes: Number(d.cleanupMinutes),
          requiresLab: d.requiresLab, requiresLotCapture: d.requiresLotCapture, active: d.active,
        },
      });
      toast({ title: item ? 'Procedure updated' : 'Procedure added' });
      onOpenChange(false);
    } catch (err) {
      const e = err as { response?: { data?: { message?: string | string[] } } };
      const m = e.response?.data?.message;
      toast({ title: 'Could not save', description: Array.isArray(m) ? m.join(', ') : m, variant: 'destructive' });
    }
  };

  const num = (k: 'prepMinutes' | 'baseMinutes' | 'perToothMinutes' | 'cleanupMinutes', label: string) => (
    <div className="space-y-1">
      <Label htmlFor={k}>{label}</Label>
      <Input id={k} type="number" min={0} value={d[k]} onChange={(e) => set(k, e.target.value)} />
    </div>
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-lg overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{item ? `Edit ${item.code}` : 'Add procedure'}</SheetTitle>
          <SheetDescription>Local codes use the form D-1234. Durations drive chair booking.</SheetDescription>
        </SheetHeader>
        <div className="grid grid-cols-2 gap-4 py-4">
          <div className="space-y-1">
            <Label htmlFor="code">Code</Label>
            <Input id="code" value={d.code} disabled={!!item} placeholder="D-2391" onChange={(e) => set('code', e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="externalCode">External code</Label>
            <Input id="externalCode" value={d.externalCode} onChange={(e) => set('externalCode', e.target.value)} />
          </div>
          <div className="col-span-2 space-y-1">
            <Label htmlFor="name">Name</Label>
            <Input id="name" value={d.name} onChange={(e) => set('name', e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Category</Label>
            <Select value={d.category} onValueChange={(v) => set('category', v)}>
              <SelectTrigger aria-label="Category"><SelectValue /></SelectTrigger>
              <SelectContent>{categories.map((c) => <SelectItem key={c} value={c}>{labelize(c)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Charted against</Label>
            <Select value={d.toothScope} onValueChange={(v) => set('toothScope', v)}>
              <SelectTrigger aria-label="Charted against"><SelectValue /></SelectTrigger>
              <SelectContent>{TOOTH_SCOPES.map((c) => <SelectItem key={c} value={c}>{labelize(c)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="price">List price</Label>
            <Input id="price" inputMode="decimal" value={d.price} onChange={(e) => set('price', e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="currency">Currency</Label>
            <Input id="currency" maxLength={3} value={d.currency} onChange={(e) => set('currency', e.target.value)} />
          </div>
          <div className="col-span-2 space-y-1">
            <Label htmlFor="billingCode">RCM billing code</Label>
            <Input id="billingCode" value={d.billingCode} onChange={(e) => set('billingCode', e.target.value)} />
          </div>
          {num('prepMinutes', 'Prep (min)')}
          {num('baseMinutes', 'Base (min)')}
          {num('perToothMinutes', 'Per extra tooth (min)')}
          {num('cleanupMinutes', 'Cleanup (min)')}
          {([['requiresLab', 'Needs a lab case'], ['requiresLotCapture', 'Record implant/material lot'], ['active', 'Active']] as const).map(([k, label]) => (
            <label key={k} className="col-span-2 flex items-center justify-between rounded-md border px-3 py-2 text-sm">
              {label}
              <Switch checked={d[k]} onCheckedChange={(v) => set(k, v)} aria-label={label} />
            </label>
          ))}
        </div>
        <SheetFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => void submit()} disabled={save.isPending || !d.code.trim() || !d.name.trim()}>Save</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
