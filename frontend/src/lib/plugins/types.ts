import { type ComponentType } from 'react';

export interface PluginNavItem {
  href: string;
  labelKey: string;
  icon: string;
}

export interface PluginNavSection {
  section: string;
  labelKey: string;
  icon: string;
  children: PluginNavItem[];
}

export interface PluginEncounterExtensions {
  chartingPanels?: ComponentType<ChartingPanelProps>[];
  encounterSidebarWidgets?: ComponentType<EncounterWidgetProps>[];
}

export interface ChartingPanelProps {
  encounterId: string;
  patientId: string;
  encounterType: string;
}

export interface EncounterWidgetProps {
  encounterId: string;
  patientId: string;
}

export interface PatientTabProps {
  patientId: string;
}

/**
 * A tab a plugin adds to the patient profile page
 * (`/patients/[patientId]?tab=<key>`).
 */
export interface PluginPatientTab {
  /** Unique across plugins; used in the `?tab=` query param. */
  key: string;
  /** Tab label; plain text, or a next-intl key when `labelIsKey` is true. */
  label: string;
  labelIsKey?: boolean;
  /** Lucide icon name resolved through icon-map. */
  icon?: string;
  /** Hide the tab unless the user's token carries this permission. */
  requiredPermission?: string;
  /** Lower numbers come first; built-in Overview is always first. */
  order?: number;
  component: ComponentType<PatientTabProps>;
}

export interface PluginPatientExtensions {
  tabs?: PluginPatientTab[];
}

export interface FrontendPluginManifest {
  id: string;
  name: string;
  featureFlag: string;
  navigation: PluginNavSection[];
  encounterExtensions?: PluginEncounterExtensions;
  patientExtensions?: PluginPatientExtensions;
  translations?: Record<string, Record<string, string>>;
  pageComponent?: ComponentType<PluginPageProps>;
}

export interface PluginPageProps {
  pluginId: string;
  subPath: string[];
}
