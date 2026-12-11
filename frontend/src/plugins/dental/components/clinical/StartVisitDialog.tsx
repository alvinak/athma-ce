'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Stethoscope } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import { useCreateEncounter } from '@/modules/clinical/hooks/use-encounters';
import { EncounterClass, EncounterStatus } from '@/modules/clinical/types/encounter';
import { apiError } from '../../lib/format';
import { StaffPicker, type PickedStaff } from '../StaffPicker';

const VISIT_TYPES = [
  { value: 'dental_visit', label: 'Dental visit' },
  { value: 'dental_procedure', label: 'Dental procedure' },
  { value: 'dental_recall', label: 'Recall / hygiene' },
  { value: 'dental_emergency', label: 'Dental emergency' },
] as const;

/**
 * Starts a dental encounter (in progress, now) for a walk-in or a patient
 * already in the chair, then opens its charting page where the dental panel
 * and the dental exam forms appear.
 */
export function StartVisitDialog({ patientId }: { patientId: string }) {
  const { locale } = useParams() as { locale: string };
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<string>('dental_visit');
  const [clinician, setClinician] = useState<PickedStaff | null>(null);
  const create = useCreateEncounter();

  const start = async () => {
    if (!clinician) return;
    try {
      const encounter = await create.mutateAsync({
        patientId,
        primaryStaffId: clinician.id,
        encounterClass: EncounterClass.AMB,
        encounterType: type,
        status: EncounterStatus.IN_PROGRESS,
        startTime: new Date().toISOString(),
      });
      setOpen(false);
      router.push(`/${locale}/encounters/${encounter.id}/charting`);
    } catch (err) {
      toast({ title: 'Could not start the visit', description: apiError(err), variant: 'destructive' });
    }
  };

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Stethoscope className="h-4 w-4 mr-2" aria-hidden />Start dental visit
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Start dental visit</DialogTitle>
            <DialogDescription>Opens an encounter now and takes you to its charting page.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Visit type</Label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger aria-label="Visit type"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {VISIT_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dental-visit-clinician">Clinician</Label>
              <StaffPicker id="dental-visit-clinician" value={clinician} onChange={setClinician} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={start} disabled={!clinician || create.isPending}>
              {create.isPending ? 'Starting…' : 'Start visit'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
