'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToneBadge } from '@/components/ui/tone-badge';
import { useToast } from '@/components/ui/use-toast';
import { useConsent, useConsents, useFileDataUrl, useRevokeConsent } from '../../hooks/use-dental';
import { apiError, humanize } from '../../lib/format';
import { useHasPermission } from '../../lib/permissions';
import type { DentalConsent } from '../../types';
import { ReasonDialog } from '../clinical/ClinicalRecords';
import { ConsentCaptureDialog } from './ConsentCaptureDialog';

const when = (iso: string) => new Date(iso).toLocaleString();

/** The patient's dental consents: who signed what and when, the signatures, and revocation. */
export function ConsentsView({ patientId }: { patientId: string }) {
  const { toast } = useToast();
  const canCapture = useHasPermission('dental.consent.capture');
  const { data: consents, isLoading } = useConsents(patientId);
  const revoke = useRevokeConsent(patientId);
  const [capturing, setCapturing] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<DentalConsent | null>(null);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-semibold">Consents</h3>
        {canCapture && <Button size="sm" onClick={() => setCapturing(true)}>Record consent</Button>}
      </div>
      {isLoading ? <Skeleton className="h-24 w-full" /> : !consents?.length ? (
        <p className="text-sm text-muted-foreground">No dental consents recorded.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Consent</TableHead>
              <TableHead>Procedures</TableHead>
              <TableHead>Signed by</TableHead>
              <TableHead>Signed</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-end"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {consents.map((c) => (
              <TableRow key={c.id}>
                <TableCell>
                  <div className="font-medium">{c.title}</div>
                  <div className="text-xs text-muted-foreground">v{c.templateVersion} · {c.language.toUpperCase()}{c.planId ? ' · plan' : ''}</div>
                </TableCell>
                <TableCell className="font-mono text-xs">{c.procedureCodes.join(', ') || '—'}</TableCell>
                <TableCell>{c.signer === 'guardian' ? `${c.guardianName} (${humanize(c.guardianRelation ?? 'guardian')})` : 'Patient'}</TableCell>
                <TableCell className="whitespace-nowrap text-sm">{when(c.capturedAt)}</TableCell>
                <TableCell>
                  {c.status === 'granted' ? <ToneBadge tone="green">Granted</ToneBadge> : <ToneBadge tone="red">Revoked</ToneBadge>}
                </TableCell>
                <TableCell className="space-x-1 text-end">
                  <Button size="sm" variant="ghost" onClick={() => setViewing(c.id)}>View</Button>
                  {canCapture && c.status === 'granted' && (
                    <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setRevoking(c)}>Revoke</Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <ConsentCaptureDialog patientId={patientId} open={capturing} onClose={() => setCapturing(false)} />
      <ConsentDetail id={viewing} onClose={() => setViewing(null)} />
      <ReasonDialog
        title={`Revoke ${revoking?.title ?? 'consent'}?`}
        open={!!revoking}
        busy={revoke.isPending}
        onClose={() => setRevoking(null)}
        onConfirm={(reason) => {
          const c = revoking;
          setRevoking(null);
          if (!c) return;
          revoke.mutateAsync({ id: c.id, reason })
            .then(() => toast({ title: 'Consent revoked' }))
            .catch((err) => toast({ title: 'Could not revoke', description: apiError(err), variant: 'destructive' }));
        }}
      />
    </div>
  );
}

function Signature({ url, label }: { url: string; label: string }) {
  const { url: src, isLoading } = useFileDataUrl(url);
  return (
    <figure className="space-y-1">
      {isLoading || !src ? <Skeleton className="h-24 w-full" /> : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={label} className="h-24 w-full rounded border bg-white object-contain" />
      )}
      <figcaption className="text-xs text-muted-foreground">{label}</figcaption>
    </figure>
  );
}

function ConsentDetail({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { data: c } = useConsent(id);
  return (
    <Dialog open={!!id} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{c?.title ?? 'Consent'}</DialogTitle></DialogHeader>
        {!c ? <Skeleton className="h-40 w-full" /> : (
          <div className="space-y-3 text-sm">
            {c.template && (
              <article dir={c.language === 'ar' ? 'rtl' : 'ltr'} lang={c.language} className="max-h-56 space-y-2 overflow-y-auto rounded-md border bg-muted/30 p-3">
                <p className="whitespace-pre-wrap">{c.template.content}</p>
                {c.template.legalText && <p className="font-medium">{c.template.legalText}</p>}
              </article>
            )}
            <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
              <dt className="text-muted-foreground">Procedures</dt><dd className="font-mono text-xs">{c.procedureCodes.join(', ') || '—'}</dd>
              <dt className="text-muted-foreground">Photo use</dt><dd>{c.photoUseConsent ? 'Agreed' : 'Not agreed'}</dd>
              <dt className="text-muted-foreground">Signed</dt><dd>{when(c.capturedAt)}</dd>
              {c.guardianIdNumber && <><dt className="text-muted-foreground">Guardian ID</dt><dd>{c.guardianIdNumber}</dd></>}
              <dt className="text-muted-foreground">Content hash</dt><dd className="break-all font-mono text-xs">{c.contentHash}</dd>
              {c.status === 'revoked' && <><dt className="text-muted-foreground">Revoked</dt><dd>{c.revokedAt ? when(c.revokedAt) : ''} — {c.revokeReason}</dd></>}
            </dl>
            <div className="grid gap-3 sm:grid-cols-2">
              <Signature url={c.signatureUrl} label={c.signer === 'guardian' ? `Signed by ${c.guardianName}` : 'Patient signature'} />
              {c.witnessSignatureUrl && <Signature url={c.witnessSignatureUrl} label="Witness signature" />}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
