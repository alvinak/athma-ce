'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ExternalLink, Smile } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { ChartingPanelProps } from '@/lib/plugins/types';
import { MedicalAlertBanner } from '../components/MedicalAlertsCard';
import { AddDiagnosisForm, AddProcedureForm, teethText } from '../components/clinical/ClinicalEntryForms';
import { ClinicalRecords } from '../components/clinical/ClinicalRecords';
import { ImageGallery } from '../components/images/ImageGallery';
import { Odontogram } from '../components/odontogram/Odontogram';
import { useChartLayout } from '../components/odontogram/ChartView';
import { PlanOrders } from '../components/plans/PlanOrders';
import { RxList } from '../components/rx/RxList';
import { useDiagnoses, usePatientChart } from '../hooks/use-dental';
import { apiError } from '../lib/format';
import { useHasPermission } from '../lib/permissions';
import type { Numbering } from '../lib/rules/tooth-numbering';

/**
 * Dental work for one encounter, shown on the charting page of `dental_*`
 * encounters only: pick teeth on the odontogram, record diagnoses and
 * procedures against them, complete procedures, prescribe and attach images. The exam
 * templates (general, ortho, endo, pedo, oral surgery) are core Form Master
 * forms and open from the Forms drawer.
 */
export function DentalEncounterPanel({ encounterId, patientId, encounterType }: ChartingPanelProps) {
  const canRead = useHasPermission('dental.clinical.read');
  if (!encounterType?.startsWith('dental_') || !canRead) return null;
  return <Panel encounterId={encounterId} patientId={patientId} />;
}

function Panel({ encounterId, patientId }: { encounterId: string; patientId: string }) {
  const { locale } = useParams() as { locale: string };
  const canWrite = useHasPermission('dental.clinical.write');
  const canImages = useHasPermission('dental.image.read');
  const { data: chart, isLoading, error } = usePatientChart(patientId);
  const { data: diagnoses = [] } = useDiagnoses(patientId, { encounterId });
  const view = useChartLayout(chart, 'auto');
  const [numbering, setNumbering] = useState<Numbering>('FDI');
  const [picked, setPicked] = useState<number[]>([]);

  useEffect(() => { if (chart) setNumbering(chart.settings.defaultNumbering); }, [chart]);

  const toggle = (tooth: number) =>
    setPicked((p) => (p.includes(tooth) ? p.filter((t) => t !== tooth) : [...p, tooth].sort((a, b) => a - b)));

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Smile className="h-4 w-4" aria-hidden />Dental
        </CardTitle>
        <Button variant="ghost" size="sm" asChild>
          <Link href={`/${locale}/patients/${patientId}?tab=dental`}>
            Full chart<ExternalLink className="h-3.5 w-3.5 ms-1.5" aria-hidden />
          </Link>
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <MedicalAlertBanner patientId={patientId} />

        {isLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : error || !chart ? (
          <p className="text-sm text-destructive">Could not load the chart: {apiError(error)}</p>
        ) : (
          <div className="space-y-2">
            <Odontogram layout={view.layout} teeth={view.teeth} faded={view.faded} numbering={numbering}
              highlight={new Set(picked)} onSelect={toggle} className="max-w-3xl" />
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">Picked teeth:</span>
              <span className="font-medium">{picked.length ? teethText(picked, numbering) : 'none (whole mouth)'}</span>
              {picked.length > 0 && <Button variant="ghost" size="sm" onClick={() => setPicked([])}>Clear</Button>}
            </div>
          </div>
        )}

        {canWrite && (
          <Tabs defaultValue="diagnosis">
            <TabsList>
              <TabsTrigger value="diagnosis">Add diagnosis</TabsTrigger>
              <TabsTrigger value="procedure">Add procedure</TabsTrigger>
            </TabsList>
            <TabsContent value="diagnosis">
              <AddDiagnosisForm patientId={patientId} encounterId={encounterId} teeth={picked}
                numbering={numbering} onSaved={() => setPicked([])} />
            </TabsContent>
            <TabsContent value="procedure">
              <AddProcedureForm patientId={patientId} encounterId={encounterId} teeth={picked}
                numbering={numbering} diagnoses={diagnoses} onSaved={() => setPicked([])} />
            </TabsContent>
          </Tabs>
        )}

        <PlanOrders patientId={patientId} encounterId={encounterId} numbering={numbering} />

        <ClinicalRecords patientId={patientId} encounterId={encounterId} numbering={numbering} />

        <RxList patientId={patientId} encounterId={encounterId} />

        {canImages && (
          <ImageGallery patientId={patientId} encounterId={encounterId} numbering={numbering} defaultTeeth={picked} />
        )}

        <p className="text-xs text-muted-foreground">
          Exam templates (general, ortho, endo, pedo, oral surgery) are in the Forms drawer.
        </p>
      </CardContent>
    </Card>
  );
}
