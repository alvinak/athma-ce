'use client';

import { useSearchParams } from 'next/navigation';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { PatientTabProps } from '@/lib/plugins/types';
import { MedicalAlertBanner, MedicalAlertsCard } from '../components/MedicalAlertsCard';
import { ConsentsView } from '../components/consent/ConsentsView';
import { TreatmentPlansView } from '../components/plans/TreatmentPlansView';
import { FinanceView } from '../components/billing/FinanceView';
import { ClinicalRecords } from '../components/clinical/ClinicalRecords';
import { StartVisitDialog } from '../components/clinical/StartVisitDialog';
import { ImageGallery } from '../components/images/ImageGallery';
import { LabCasesView } from '../components/lab/LabCasesView';
import { RxList } from '../components/rx/RxList';
import { ChartView } from '../components/odontogram/ChartView';
import { PerioView } from '../components/perio/PerioView';
import { useHasPermission } from '../lib/permissions';
import { PatientVisits } from '../components/scheduling/PatientVisits';

/**
 * The "Dental" tab on the patient page. The alert banner stays on top; each
 * sub-tab shows only with its read permission. `?dentalTab=` opens one.
 */
export function DentalPatientTab({ patientId }: PatientTabProps) {
  const canChart = useHasPermission('dental.chart.read');
  const canPerio = useHasPermission('dental.perio.read');
  const canClinical = useHasPermission('dental.clinical.read');
  const canImages = useHasPermission('dental.image.read');
  const canPlans = useHasPermission('dental.plan.read');
  const canConsents = useHasPermission('dental.consent.read');
  const canLab = useHasPermission('dental.lab.read');
  const canFinance = useHasPermission('dental.billing.read');
  const canVisits = useHasPermission('dental.schedule.read');
  const canCreateEncounter = useHasPermission('encounter.create');
  const canWriteClinical = useHasPermission('dental.clinical.write');
  const canStart = canCreateEncounter && canWriteClinical;
  const requested = useSearchParams().get('dentalTab');
  const first = canChart ? 'chart' : canPerio ? 'perio' : canClinical ? 'treatment' : 'alerts';
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1"><MedicalAlertBanner patientId={patientId} /></div>
        {canStart && <StartVisitDialog patientId={patientId} />}
      </div>
      <Tabs defaultValue={requested ?? first}>
        <TabsList>
          {canChart && <TabsTrigger value="chart">Chart</TabsTrigger>}
          {canPerio && <TabsTrigger value="perio">Perio</TabsTrigger>}
          {canClinical && <TabsTrigger value="treatment">Treatment</TabsTrigger>}
          {canPlans && <TabsTrigger value="plans">Plans</TabsTrigger>}
          {canImages && <TabsTrigger value="images">Images</TabsTrigger>}
          {canConsents && <TabsTrigger value="consents">Consents</TabsTrigger>}
          {canLab && <TabsTrigger value="lab">Lab</TabsTrigger>}
          {canFinance && <TabsTrigger value="finance">Finance</TabsTrigger>}
          {canVisits && <TabsTrigger value="visits">Visits</TabsTrigger>}
          <TabsTrigger value="alerts">Medical alerts</TabsTrigger>
        </TabsList>
        {canChart && <TabsContent value="chart"><ChartView patientId={patientId} /></TabsContent>}
        {canPerio && <TabsContent value="perio"><PerioView patientId={patientId} /></TabsContent>}
        {canClinical && (
          <TabsContent value="treatment" className="space-y-5">
            <ClinicalRecords patientId={patientId} numbering="FDI" />
            <RxList patientId={patientId} />
          </TabsContent>
        )}
        {canPlans && <TabsContent value="plans"><TreatmentPlansView patientId={patientId} /></TabsContent>}
        {canImages && <TabsContent value="images"><ImageGallery patientId={patientId} /></TabsContent>}
        {canConsents && <TabsContent value="consents"><ConsentsView patientId={patientId} /></TabsContent>}
        {canLab && <TabsContent value="lab"><LabCasesView patientId={patientId} numbering="FDI" /></TabsContent>}
        {canFinance && <TabsContent value="finance"><FinanceView patientId={patientId} numbering="FDI" /></TabsContent>}
        {canVisits && <TabsContent value="visits"><PatientVisits patientId={patientId} /></TabsContent>}
        <TabsContent value="alerts"><MedicalAlertsCard patientId={patientId} /></TabsContent>
      </Tabs>
    </div>
  );
}
