import { pluginRegistry } from '@/lib/plugins/plugin-registry';
import type { FrontendPluginManifest } from '@/lib/plugins/types';
import { DentalEncounterPanel } from './extensions/DentalEncounterPanel';
import { DentalPatientTab } from './extensions/DentalPatientTab';

const dentalPlugin: FrontendPluginManifest = {
  id: 'dental',
  name: 'Dental',
  featureFlag: 'feature.nav.dental',
  navigation: [
    {
      section: 'dental',
      labelKey: 'nav.dental',
      icon: 'Smile',
      children: [
        { href: '/dental/chair-board', labelKey: 'nav.dentalChairBoard', icon: 'CalendarClock' },
        { href: '/dental/waitlist', labelKey: 'nav.dentalWaitlist', icon: 'Timer' },
        { href: '/dental/recalls', labelKey: 'nav.dentalRecalls', icon: 'Bell' },
        { href: '/dental/plan-approvals', labelKey: 'nav.dentalPlanApprovals', icon: 'FileCheck' },
        { href: '/dental/lab-cases', labelKey: 'nav.dentalLabCases', icon: 'FlaskConical' },
        { href: '/dental/catalog', labelKey: 'nav.dentalCatalog', icon: 'BookOpen' },
        { href: '/dental/chairs', labelKey: 'nav.dentalChairs', icon: 'Settings' },
      ],
    },
  ],
  encounterExtensions: {
    chartingPanels: [DentalEncounterPanel],
  },
  patientExtensions: {
    tabs: [
      {
        key: 'dental',
        label: 'nav.dental',
        labelIsKey: true,
        icon: 'Smile',
        requiredPermission: 'dental.alert.read',
        order: 20,
        component: DentalPatientTab,
      },
    ],
  },
};

pluginRegistry.register(dentalPlugin);

export { dentalPlugin };
export * from './types';
export * from './hooks/use-dental';
export * from './services/dental-service';
export * from './hooks/use-scheduling';
export * from './services/scheduling-service';
