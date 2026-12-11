'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useToast } from '@/components/ui/use-toast';
import { usePatient } from '@/modules/clinical/hooks/use-patients';
import { useCaptureConsent, useConsentReference, useConsentTemplates } from '../../hooks/use-dental';
import { apiError, humanize, LANGUAGE_NAMES } from '../../lib/format';
import { ageInYears } from '../../lib/rules/consent';
import { StaffPicker, type PickedStaff } from '../StaffPicker';
import { SignaturePad, type SignaturePadHandle } from './SignaturePad';

/**
 * Captures a signed dental consent: template and language, the wording the
 * patient reads, the procedures it covers, photo use, who signs (a guardian
 * below the minor age), a witness when the template needs one, and the
 * signatures.
 */
export function ConsentCaptureDialog({ patientId, planId, encounterId, templateCode, open, onClose }: {
  patientId: string;
  planId?: string;
  encounterId?: string;
  templateCode?: string;
  open: boolean;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const { data: patient } = usePatient(patientId);
  const { data: reference } = useConsentReference();
  const minorAge = reference?.minorAgeYears ?? 18;
  const [language, setLanguage] = useState('en');
  const { data, isLoading } = useConsentTemplates(planId, language, open);
  const capture = useCaptureConsent(patientId);
  const [code, setCode] = useState(templateCode ?? '');
  const [codes, setCodes] = useState<string[]>([]);
  const [photoUse, setPhotoUse] = useState(false);
  const [signer, setSigner] = useState<'patient' | 'guardian'>('patient');
  const [guardianName, setGuardianName] = useState('');
  const [guardianRelation, setGuardianRelation] = useState('parent');
  const [guardianId, setGuardianId] = useState('');
  const [witness, setWitness] = useState<PickedStaff | null>(null);
  const [signed, setSigned] = useState(false);
  const [witnessSigned, setWitnessSigned] = useState(false);
  const pad = useRef<SignaturePadHandle>(null);
  const witnessPad = useRef<SignaturePadHandle>(null);

  const minor = patient?.dateOfBirth ? ageInYears(patient.dateOfBirth) < minorAge : false;
  useEffect(() => { if (minor) setSigner('guardian'); }, [minor]);
  useEffect(() => { if (templateCode) setCode(templateCode); }, [templateCode]);

  const templates = data?.templates ?? [];
  const template = templates.find((t) => t.templateCode === code) ?? null;
  useEffect(() => {
    if (template) setCodes(template.planProcedureCodes ?? []);
  }, [template?.templateCode, template?.planProcedureCodes]); // eslint-disable-line react-hooks/exhaustive-deps

  const needsWitness = !!template?.requiresWitness;
  const ready = !!template && signed && (signer === 'patient' || guardianName.trim().length > 0)
    && (!needsWitness || (!!witness && witnessSigned));

  const submit = async () => {
    if (!template) return;
    const signature = await pad.current?.toBlob();
    if (!signature) return;
    const form = new FormData();
    form.append('templateCode', template.templateCode);
    form.append('language', template.language);
    if (planId) form.append('planId', planId);
    if (encounterId) form.append('encounterId', encounterId);
    if (codes.length) form.append('procedureCodes', codes.join(','));
    form.append('photoUseConsent', String(photoUse));
    form.append('signer', signer);
    if (signer === 'guardian') {
      form.append('guardianName', guardianName.trim());
      form.append('guardianRelation', guardianRelation);
      if (guardianId.trim()) form.append('guardianIdNumber', guardianId.trim());
    }
    form.append('signature', signature, 'signature.png');
    if (witness) {
      form.append('witnessStaffId', witness.id);
      const w = await witnessPad.current?.toBlob();
      if (w) form.append('witnessSignature', w, 'witness.png');
    }
    try {
      await capture.mutateAsync(form);
      toast({ title: 'Consent recorded', description: template.title });
      onClose();
    } catch (err) {
      toast({ title: 'Could not record the consent', description: apiError(err), variant: 'destructive' });
    }
  };

  const toggleCode = (c: string) => setCodes((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c].sort()));

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Record consent</DialogTitle>
          <DialogDescription>Read the consent with the patient, then both sign below.</DialogDescription>
        </DialogHeader>
        {isLoading ? <Skeleton className="h-40 w-full" /> : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
              <div className="space-y-1">
                <Label>Consent</Label>
                <Select value={code} onValueChange={setCode}>
                  <SelectTrigger aria-label="Consent template"><SelectValue placeholder="Choose a consent" /></SelectTrigger>
                  <SelectContent>
                    {templates.map((t) => (
                      <SelectItem key={t.templateCode} value={t.templateCode}>{t.title}{t.capturedForPlan ? ' (signed for this plan)' : ''}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {data?.missingTemplates.length ? (
                  <p className="text-xs text-amber-700 dark:text-amber-400">Missing templates: {data.missingTemplates.join(', ')}</p>
                ) : null}
              </div>
              <div className="space-y-1">
                <Label>Language</Label>
                <Select value={language} onValueChange={setLanguage}>
                  <SelectTrigger aria-label="Language"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(reference?.languages ?? ['en']).map((l) => <SelectItem key={l} value={l}>{LANGUAGE_NAMES[l] ?? l}</SelectItem>)}
                  </SelectContent>
                </Select>
                {template && template.language !== language && (
                  <p className="text-xs text-muted-foreground">Not available in {LANGUAGE_NAMES[language]}; shown in English.</p>
                )}
              </div>
            </div>

            {template && (
              <>
                <article dir={template.language === 'ar' ? 'rtl' : 'ltr'} lang={template.language}
                  className="max-h-64 space-y-2 overflow-y-auto rounded-md border bg-muted/30 p-3 text-sm">
                  <h3 className="font-semibold">{template.title}</h3>
                  <p className="whitespace-pre-wrap">{template.content}</p>
                  {template.legalText && <p className="font-medium">{template.legalText}</p>}
                </article>

                <div className="space-y-1">
                  <Label>Procedures covered</Label>
                  {template.planProcedureCodes ? (
                    <p className="text-sm">{template.planProcedureCodes.join(', ') || 'none in this plan'}</p>
                  ) : (
                    <div className="flex flex-wrap gap-1" role="group" aria-label="Procedures covered">
                      {template.catalogCodes.map((c) => (
                        <Button key={c} type="button" size="sm" variant={codes.includes(c) ? 'default' : 'outline'} className="h-7 font-mono text-xs"
                          aria-pressed={codes.includes(c)} onClick={() => toggleCode(c)}>{c}</Button>
                      ))}
                    </div>
                  )}
                </div>

                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={photoUse} onChange={(e) => setPhotoUse(e.target.checked)} />
                  I agree that clinical photographs may be used, without my name, for teaching and records.
                </label>

                <div className="space-y-2">
                  <Label>Signed by</Label>
                  <ToggleGroup type="single" size="sm" variant="outline" value={signer}
                    onValueChange={(v) => v && setSigner(v as 'patient' | 'guardian')} aria-label="Signed by">
                    <ToggleGroupItem value="patient" disabled={minor}>Patient</ToggleGroupItem>
                    <ToggleGroupItem value="guardian">Parent or guardian</ToggleGroupItem>
                  </ToggleGroup>
                  {minor && <p className="text-xs text-muted-foreground">The patient is under {minorAge}: a parent or guardian signs.</p>}
                  {signer === 'guardian' && (
                    <div className="grid gap-2 sm:grid-cols-3">
                      <Input aria-label="Guardian name" placeholder="Guardian name" value={guardianName} onChange={(e) => setGuardianName(e.target.value)} />
                      <Select value={guardianRelation} onValueChange={setGuardianRelation}>
                        <SelectTrigger aria-label="Relation"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {(reference?.guardianRelations ?? ['parent']).map((r) => <SelectItem key={r} value={r}>{humanize(r)}</SelectItem>)}
                        </SelectContent>
                      </Select>
                      <Input aria-label="Guardian ID number" placeholder="ID number (optional)" value={guardianId} onChange={(e) => setGuardianId(e.target.value)} />
                    </div>
                  )}
                </div>

                <SignaturePad ref={pad} label={signer === 'guardian' ? 'Guardian signature' : 'Patient signature'} onChange={setSigned} />

                <div className="space-y-2">
                  <Label htmlFor="consent-witness">Witness{needsWitness ? ' (required)' : ' (optional)'}</Label>
                  <StaffPicker id="consent-witness" value={witness} onChange={setWitness} placeholder="Search staff for the witness" />
                  {witness && <SignaturePad ref={witnessPad} label="Witness signature" onChange={setWitnessSigned} />}
                </div>
              </>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void submit()} disabled={!ready || capture.isPending}>{capture.isPending ? 'Saving…' : 'Record consent'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
