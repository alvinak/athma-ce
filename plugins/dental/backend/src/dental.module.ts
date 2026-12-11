import { Module } from '@nestjs/common';
import { AthmaPluginModule, PluginContext } from '@athma/plugin-sdk';
import { CoreQueries } from './common/core-queries';
import { CatalogController } from './catalog/catalog.controller';
import { CatalogService } from './catalog/catalog.service';
import { AlertsController } from './alerts/alerts.controller';
import { AlertsService } from './alerts/alerts.service';
import { DentalSettings } from './common/dental-settings';
import { ChartController } from './chart/chart.controller';
import { ChartService } from './chart/chart.service';
import { PerioController } from './perio/perio.controller';
import { PerioService } from './perio/perio.service';
import { CoreApiClient } from './common/core-api.client';
import { ClinicalController } from './clinical/clinical.controller';
import { DiagnosesService } from './clinical/diagnoses.service';
import { ProceduresService } from './clinical/procedures.service';
import { ImagesController } from './images/images.controller';
import { ImagesService } from './images/images.service';
import { PlansController } from './plans/plans.controller';
import { PlansService } from './plans/plans.service';
import { ConsentController } from './consent/consent.controller';
import { ConsentService } from './consent/consent.service';
import { BillingController } from './billing/billing.controller';
import { BillingService } from './billing/billing.service';
import { RxController } from './rx/rx.controller';
import { RxService } from './rx/rx.service';
import { LabController } from './lab/lab.controller';
import { LabService } from './lab/lab.service';
import { SchedulingController } from './scheduling/scheduling.controller';
import { ChairsService } from './scheduling/chairs.service';
import { BookingService } from './scheduling/booking.service';
import { WaitlistService } from './scheduling/waitlist.service';
import { RecallsService } from './scheduling/recalls.service';

const ENCOUNTER_TYPES = [
  { code: 'dental_visit', display: 'Dental Visit', description: 'Routine dental consultation or treatment visit' },
  { code: 'dental_emergency', display: 'Dental Emergency', description: 'Unscheduled visit for dental pain, trauma or infection' },
  { code: 'dental_recall', display: 'Dental Recall', description: 'Periodic recall: exam, hygiene and review' },
  { code: 'dental_procedure', display: 'Dental Procedure', description: 'Planned procedure appointment from a treatment plan' },
];

@Module({
  controllers: [CatalogController, AlertsController, ChartController, PerioController, ClinicalController, ImagesController,
    PlansController, ConsentController, BillingController, RxController, LabController, SchedulingController],
  providers: [
    CoreQueries, CoreApiClient, DentalSettings, CatalogService, AlertsService, ChartService, PerioService,
    DiagnosesService, ProceduresService, ImagesService, PlansService, ConsentService,
    BillingService, RxService, LabService, ChairsService, BookingService, WaitlistService, RecallsService,
  ],
})
export class DentalModule implements AthmaPluginModule {
  async onPluginInit(context: PluginContext): Promise<void> {
    for (const t of ENCOUNTER_TYPES) {
      context.extensionRegistry.registerEncounterType({ ...t, encounterClass: 'AMB', pluginId: context.pluginId });
    }
  }
}
