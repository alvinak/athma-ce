'use client';

import { useRef, useState } from 'react';
import { Download, FileImage, Loader2, Upload } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { useImageAction, useImageFile, useImages, useUploadImage } from '../../hooks/use-dental';
import { apiError } from '../../lib/format';
import { useHasPermission } from '../../lib/permissions';
import { ACCEPTED_FILES, IMAGE_MODALITIES, MAX_IMAGE_BYTES, RADIOGRAPHIC, parseTeeth, type ImageModality } from '../../lib/rules/images';
import { formatTooth, type Numbering } from '../../lib/rules/tooth-numbering';
import type { DentalImage } from '../../types';

const MODALITY_LABEL: Record<ImageModality, string> = {
  periapical: 'Periapical', bitewing: 'Bitewing', opg: 'OPG (panoramic)', cephalometric: 'Cephalometric', cbct: 'CBCT',
  intraoral_photo: 'Intraoral photo', extraoral_photo: 'Extraoral photo', scan_3d: '3D scan', other: 'Other',
};

const size = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const teethLabel = (teeth: number[], n: Numbering) => (teeth.length ? teeth.map((t) => formatTooth(t, n)).join(', ') : 'No teeth linked');

function Thumb({ image }: { image: DentalImage }) {
  const { url, isLoading } = useImageFile(image, image.previewable);
  if (!image.previewable) {
    return <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground"><FileImage className="h-8 w-8" /><span className="text-xs">{image.fileName.split('.').pop()?.toUpperCase()}</span></div>;
  }
  if (isLoading || !url) return <Skeleton className="h-full w-full" />;
  // eslint-disable-next-line @next/next/no-img-element -- object URL from an authenticated fetch
  return <img src={url} alt={`${MODALITY_LABEL[image.modality]} ${image.fileName}`} className="h-full w-full object-cover" />;
}

function UploadDialog({ patientId, encounterId, open, onOpenChange, defaultTeeth }: {
  patientId: string; encounterId?: string; open: boolean; onOpenChange: (o: boolean) => void; defaultTeeth?: number[];
}) {
  const { toast } = useToast();
  const upload = useUploadImage(patientId);
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [modality, setModality] = useState<ImageModality>('periapical');
  const [teeth, setTeeth] = useState(defaultTeeth?.join(' ') ?? '');
  const [takenOn, setTakenOn] = useState('');
  const [dose, setDose] = useState('');
  const [notes, setNotes] = useState('');
  const [progress, setProgress] = useState(0);

  let teethError: string | null = null;
  try { parseTeeth(teeth); } catch (e) { teethError = (e as Error).message; }
  const ext = file ? (/\.[A-Za-z0-9]+$/.exec(file.name)?.[0] ?? '').toLowerCase() : '';
  const fileError = !file ? null : !ACCEPTED_FILES[ext] ? `${ext || 'This file type'} is not accepted` : file.size > MAX_IMAGE_BYTES ? 'The file is larger than 200 MB' : null;

  const reset = () => { setFile(null); setTeeth(defaultTeeth?.join(' ') ?? ''); setTakenOn(''); setDose(''); setNotes(''); setProgress(0); if (fileRef.current) fileRef.current.value = ''; };

  const submit = async () => {
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    form.append('modality', modality);
    if (teeth.trim()) form.append('teeth', parseTeeth(teeth).join(','));
    if (takenOn) form.append('takenAt', new Date(`${takenOn}T12:00:00`).toISOString());
    if (dose && RADIOGRAPHIC.has(modality)) form.append('doseValue', dose);
    if (notes.trim()) form.append('notes', notes.trim());
    if (encounterId) form.append('encounterId', encounterId);
    try {
      await upload.mutateAsync({ form, onProgress: setProgress });
      toast({ title: 'Image uploaded' });
      reset();
      onOpenChange(false);
    } catch (err) {
      toast({ title: 'Upload failed', description: apiError(err), variant: 'destructive' });
      setProgress(0);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Upload image</DialogTitle>
          <DialogDescription>JPEG, PNG and WebP are previewed; DICOM, TIFF, STL/PLY, ZIP (CBCT) and PDF are stored for download. Up to 200 MB.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="img-file">File</Label>
            <Input id="img-file" ref={fileRef} type="file" accept={Object.keys(ACCEPTED_FILES).join(',')} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            {fileError && <p className="text-xs text-destructive" role="alert">{fileError}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="img-modality">Type</Label>
              <Select value={modality} onValueChange={(v) => setModality(v as ImageModality)}>
                <SelectTrigger id="img-modality"><SelectValue /></SelectTrigger>
                <SelectContent>{IMAGE_MODALITIES.map((m) => <SelectItem key={m} value={m}>{MODALITY_LABEL[m]}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="img-date">Taken on</Label>
              <Input id="img-date" type="date" value={takenOn} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setTakenOn(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="img-teeth">Teeth (FDI, e.g. 36 37)</Label>
            <Input id="img-teeth" value={teeth} onChange={(e) => setTeeth(e.target.value)} />
            {teethError && <p className="text-xs text-destructive" role="alert">{teethError}</p>}
          </div>
          {RADIOGRAPHIC.has(modality) && (
            <div className="space-y-1">
              <Label htmlFor="img-dose">Dose (µSv, optional)</Label>
              <Input id="img-dose" type="number" min={0} step="0.1" value={dose} onChange={(e) => setDose(e.target.value)} />
            </div>
          )}
          <Textarea rows={2} placeholder="Notes (optional)" aria-label="Image notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          {upload.isPending && <Progress value={progress} aria-label="Upload progress" />}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => void submit()} disabled={!file || !!fileError || !!teethError || upload.isPending}>
            {upload.isPending ? <Loader2 className="me-1 h-4 w-4 animate-spin" /> : <Upload className="me-1 h-4 w-4" />}Upload
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Viewer({ image, patientId, numbering, onClose }: { image: DentalImage; patientId: string; numbering: Numbering; onClose: () => void }) {
  const { toast } = useToast();
  const canWrite = useHasPermission('dental.image.write');
  const action = useImageAction(patientId);
  const { url, blob, isLoading, error } = useImageFile(image);
  const [teeth, setTeeth] = useState(image.teeth.join(' '));
  const [errorReason, setErrorReason] = useState<string | null>(null);

  const download = () => {
    if (!blob) return;
    const a = document.createElement('a');
    const u = URL.createObjectURL(blob);
    a.href = u; a.download = image.fileName; a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  };
  const saveTeeth = async () => {
    try {
      await action.mutateAsync({ id: image.id, update: { teeth: parseTeeth(teeth) } });
      toast({ title: 'Teeth updated' });
    } catch (err) {
      toast({ title: 'Could not update', description: apiError(err), variant: 'destructive' });
    }
  };
  const markError = async () => {
    try {
      await action.mutateAsync({ id: image.id, reason: errorReason!.trim() });
      toast({ title: 'Image marked as entered in error' });
      onClose();
    } catch (err) {
      toast({ title: 'Could not update', description: apiError(err), variant: 'destructive' });
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>{MODALITY_LABEL[image.modality]} · {new Date(image.takenAt).toLocaleDateString()}</DialogTitle>
          <DialogDescription>
            {teethLabel(image.teeth, numbering)} · {image.fileName} · {size(image.sizeBytes)}
            {image.doseValue !== null ? ` · ${image.doseValue} ${image.doseUnit}` : ''}
          </DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[60vh] min-h-48 items-center justify-center overflow-auto rounded-md bg-black/90">
          {isLoading && <Loader2 className="h-6 w-6 animate-spin text-white" />}
          {error && <p className="text-sm text-red-300">Could not load the file: {apiError(error)}</p>}
          {/* eslint-disable-next-line @next/next/no-img-element -- object URL from an authenticated fetch */}
          {url && image.previewable && <img src={url} alt={`${MODALITY_LABEL[image.modality]} ${image.fileName}`} className="max-h-[60vh] object-contain" />}
          {url && !image.previewable && <p className="text-sm text-white">No preview for this file type. Download it to open it in a viewer.</p>}
        </div>
        {image.notes && <p className="text-sm">{image.notes}</p>}
        {canWrite && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="viewer-teeth">Teeth</Label>
              <Input id="viewer-teeth" className="h-8 w-48" value={teeth} onChange={(e) => setTeeth(e.target.value)} />
            </div>
            <Button size="sm" variant="outline" onClick={() => void saveTeeth()} disabled={action.isPending}>Save teeth</Button>
            {errorReason === null
              ? <Button size="sm" variant="ghost" onClick={() => setErrorReason('')}>Entered in error…</Button>
              : (
                <>
                  <Input className="h-8 w-64" autoFocus placeholder="Reason (required)" aria-label="Reason" value={errorReason} onChange={(e) => setErrorReason(e.target.value)} />
                  <Button size="sm" variant="destructive" disabled={!errorReason.trim() || action.isPending} onClick={() => void markError()}>Confirm</Button>
                </>
              )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={download} disabled={!blob}><Download className="me-1 h-4 w-4" />Download</Button>
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Radiographs, photos and scans of a patient, filterable by type and tooth. */
export function ImageGallery({ patientId, encounterId, numbering = 'FDI', defaultTeeth }: {
  patientId: string; encounterId?: string; numbering?: Numbering; defaultTeeth?: number[];
}) {
  const canWrite = useHasPermission('dental.image.write');
  const [modality, setModality] = useState<string>('all');
  const [tooth, setTooth] = useState('');
  const toothFilter = /^\d{2}$/.test(tooth.trim()) ? Number(tooth.trim()) : undefined;
  const { data: images, isLoading, error } = useImages(patientId, {
    encounterId, modality: modality === 'all' ? undefined : modality, tooth: toothFilter,
  });
  const [uploadOpen, setUploadOpen] = useState(false);
  const [viewing, setViewing] = useState<DentalImage | null>(null);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={modality} onValueChange={setModality}>
          <SelectTrigger className="h-8 w-44" aria-label="Image type"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            {IMAGE_MODALITIES.map((m) => <SelectItem key={m} value={m}>{MODALITY_LABEL[m]}</SelectItem>)}
          </SelectContent>
        </Select>
        <Input className="h-8 w-28" placeholder="Tooth (FDI)" aria-label="Filter by tooth" value={tooth} onChange={(e) => setTooth(e.target.value)} />
        {canWrite && <Button size="sm" className="ms-auto" onClick={() => setUploadOpen(true)}><Upload className="me-1 h-4 w-4" />Upload</Button>}
      </div>
      {isLoading && <Skeleton className="h-32 w-full" />}
      {error && <p className="text-sm text-destructive">Could not load images: {apiError(error)}</p>}
      {images && !images.length && <p className="py-6 text-center text-sm text-muted-foreground">No images{modality !== 'all' || toothFilter ? ' match the filter' : ' yet'}.</p>}
      {images && images.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {images.map((img) => (
            <li key={img.id}>
              <button type="button" onClick={() => setViewing(img)} className="block w-full overflow-hidden rounded-lg border text-start hover:ring-2 hover:ring-ring focus:outline-none focus:ring-2 focus:ring-ring">
                <div className="aspect-[4/3] bg-muted"><Thumb image={img} /></div>
                <div className="space-y-0.5 p-2">
                  <div className="flex items-center gap-1"><Badge variant="secondary" className="text-[10px]">{MODALITY_LABEL[img.modality]}</Badge></div>
                  <p className="truncate text-xs">{teethLabel(img.teeth, numbering)}</p>
                  <p className="text-[11px] text-muted-foreground">{new Date(img.takenAt).toLocaleDateString()}</p>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
      <UploadDialog patientId={patientId} encounterId={encounterId} open={uploadOpen} onOpenChange={setUploadOpen} defaultTeeth={defaultTeeth} />
      {viewing && <Viewer image={viewing} patientId={patientId} numbering={numbering} onClose={() => setViewing(null)} />}
    </div>
  );
}

