'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useStaffSearch } from '@/modules/foundation/hooks/use-staff';

export interface PickedStaff { id: string; name: string }

/** Search active staff by name and pick one (clinician, witness). */
export function StaffPicker({ id, value, onChange, placeholder = 'Search staff by name' }: {
  id: string;
  value: PickedStaff | null;
  onChange: (s: PickedStaff | null) => void;
  placeholder?: string;
}) {
  const [query, setQuery] = useState('');
  const staff = useStaffSearch({ displayName: query, status: 'active', limit: 8 });
  if (value) {
    return (
      <div className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
        <span>{value.name}</span>
        <Button variant="ghost" size="sm" onClick={() => onChange(null)}>Change</Button>
      </div>
    );
  }
  return (
    <>
      <Input id={id} placeholder={placeholder} value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
      {query.trim() && (
        <ul className="max-h-48 overflow-y-auto rounded-md border text-sm" role="listbox" aria-label="Staff">
          {staff.isLoading && <li className="px-3 py-2 text-muted-foreground">Searching…</li>}
          {staff.data?.data.length === 0 && <li className="px-3 py-2 text-muted-foreground">No match</li>}
          {staff.data?.data.map((s) => (
            <li key={s.id}>
              <button type="button" role="option" aria-selected={false} aria-label={`${s.displayName}, ${s.staffType}`}
                className="w-full px-3 py-2 text-start hover:bg-muted"
                onClick={() => { onChange({ id: s.id, name: s.displayName }); setQuery(''); }}>
                {s.displayName}
                <span className="ms-2 text-xs text-muted-foreground">{s.staffType}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
