import type { ChartCodeDefinition, ToothState } from '../lib/rules/tooth-state';
import type { DentitionKind, ToothStatus } from '../lib/rules/dentition';
import type { Numbering } from '../lib/rules/tooth-numbering';
import type { PerioSummary, SiteRecord, ToothRecordInput, SiteChange } from '../lib/rules/perio';

export type AlertSeverity = 'info' | 'caution' | 'critical';

export interface AlertDefinition {
  code: string;
  label: string;
  category: 'medication' | 'condition' | 'allergy' | 'other';
  defaultSeverity: AlertSeverity;
}

export interface MedicalAlert {
  id: string;
  patientId: string;
  code: string;
  label: string;
  category: string;
  severity: AlertSeverity;
  note: string | null;
  active: boolean;
  updatedAt: string;
  updatedBy: string | null;
}

export interface AlertReview {
  id: string;
  patientId: string;
  encounterId: string | null;
  snapshot: Array<{ code: string; severity: AlertSeverity; note: string | null }>;
  notes: string | null;
  reviewedBy: string | null;
  reviewedAt: string;
}

export interface PatientAlerts {
  alerts: MedicalAlert[];
  lastReview: AlertReview | null;
}

export interface CatalogItem {
  id: string;
  code: string;
  externalCode: string | null;
  name: string;
  category: string;
  toothScope: string;
  requiresSurfaces: boolean;
  resultingCondition: string | null;
  billingCode: string | null;
  listPriceMinor: number | null;
  currency: string | null;
  prepMinutes: number;
  baseMinutes: number;
  perToothMinutes: number;
  cleanupMinutes: number;
  consentTemplateCode: string | null;
  requiresLab: boolean;
  requiresLotCapture: boolean;
  active: boolean;
}

export interface DentalReference {
  categories: string[];
  alerts: AlertDefinition[];
}

export interface Paged<T> {
  data: T[];
  pagination: { page: number; limit: number; total: number };
}

// ─── Chart ──────────────────────────────────────────────────────────────────


export type { ChartCodeDefinition, ToothState, DentitionKind, ToothStatus, Numbering, PerioSummary, SiteRecord, ToothRecordInput, SiteChange };

export interface ChartEntry {
  id: string;
  patientId: string;
  encounterId: string | null;
  procedureId: string | null;
  tooth: number;
  code: string;
  surfaces: string;
  bridgeGroupId: string | null;
  status: 'present' | 'resolved' | 'entered_in_error';
  notes: string | null;
  recordedAt: string;
  recordedBy: string | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
  resolutionReason: string | null;
}

export interface PatientChart {
  patient: { id: string; mrn: string; displayName: string; ageYears: number | null };
  asOf: string;
  dentition: { kind: DentitionKind; eruptedPermanent: number[] };
  toothStatuses: Array<{ tooth: number; status: ToothStatus }>;
  teeth: ToothState[];
  entries: ChartEntry[];
  settings: { defaultNumbering: Numbering };
}

export interface NewChartEntry {
  tooth: number;
  code: string;
  surfaces?: string;
  notes?: string;
  recordedAt?: string;
}

export interface ChartSnapshot {
  id: string;
  patientId: string;
  encounterId: string | null;
  label: string;
  takenAt: string;
  takenBy: string | null;
}

export interface ChartComparison {
  from: { label: string; at: string };
  to: { label: string; at: string };
  changes: Array<{ tooth: number; added: string[]; removed: string[] }>;
}

// ─── Perio ──────────────────────────────────────────────────────────────────

export interface PerioExam {
  id: string;
  patientId: string;
  encounterId: string | null;
  examDate: string;
  status: 'draft' | 'final';
  examinerId: string | null;
  notes: string | null;
  summary: Partial<PerioSummary> & { pocketAlertMm?: number };
  finalizedAt: string | null;
  finalizedBy: string | null;
}

export interface PerioExamDetail extends PerioExam {
  sites: SiteRecord[];
  teeth: ToothRecordInput[];
}

export interface PerioComparison {
  from: Pick<PerioExam, 'id' | 'examDate' | 'status' | 'summary'>;
  to: Pick<PerioExam, 'id' | 'examDate' | 'status' | 'summary'>;
  worse: SiteChange[];
  better: SiteChange[];
}

// ─── Clinical: diagnoses, procedures ────────────────────────────────────────

export interface DentalDiagnosisCode {
  code: string;
  label: string;
  group: string;
}

export interface ClinicalReference {
  diagnoses: DentalDiagnosisCode[];
  materialKinds: string[];
  canals: string[];
  obturationMethods: string[];
}

export interface DentalDiagnosis {
  id: string;
  patientId: string;
  encounterId: string;
  encounterDiagnosisId: string | null;
  icdCode: string;
  label: string;
  diagnosisType: 'primary' | 'secondary' | 'rule_out' | 'differential';
  teeth: number[];
  status: 'active' | 'resolved' | 'entered_in_error';
  notes: string | null;
  statusReason: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NewDiagnosis {
  encounterId: string;
  icdCode: string;
  label?: string;
  diagnosisType?: DentalDiagnosis['diagnosisType'];
  teeth?: number[];
  notes?: string;
}

export interface DentalProcedure {
  id: string;
  patientId: string;
  encounterId: string;
  clinicalOrderId: string | null;
  catalogId: string;
  diagnosisId: string | null;
  planItemId: string | null;
  code: string;
  name: string;
  teeth: number[];
  surfaces: string;
  quadrant: number | null;
  arch: 'upper' | 'lower' | null;
  status: 'ordered' | 'completed' | 'cancelled';
  notes: string | null;
  performedBy: string | null;
  completedAt: string | null;
  completedBy: string | null;
  completionNotes: string | null;
  chartEntryIds: string[];
  orderSynced: boolean;
  chargeId: string | null;
  /** not_posted | posting | posted | failed */
  chargeStatus: string;
  chargeError: string | null;
  chargeAmountMinor: number | null;
  chargeCurrency: string | null;
  chargedAt: string | null;
  createdAt: string;
  /** From the catalogue entry: drives the completion form. */
  category: string | null;
  requiresLotCapture: boolean | null;
  requiresLab: boolean | null;
  resultingCondition: string | null;
}

export interface MaterialUsage {
  id?: string;
  kind: string;
  manufacturer?: string | null;
  product: string;
  lotNumber?: string | null;
  serialNumber?: string | null;
  expiryDate?: string | null;
  tooth?: number | null;
  notes?: string | null;
}

export interface EndoCanal {
  id?: string;
  tooth?: number;
  canal: string;
  workingLengthMm?: number | null;
  referencePoint?: string | null;
  masterApicalFile?: number | null;
  taper?: string | null;
  obturation?: string | null;
  notes?: string | null;
}

export interface DentalProcedureDetail extends DentalProcedure {
  materials: MaterialUsage[];
  canals: EndoCanal[];
}

export interface NewProcedure {
  encounterId: string;
  catalogId: string;
  teeth?: number[];
  surfaces?: string;
  quadrant?: number;
  arch?: 'upper' | 'lower';
  diagnosisId?: string;
  notes?: string;
}

export interface CompletionItem {
  procedureId: string;
  materials?: MaterialUsage[];
  canals?: EndoCanal[];
  notes?: string;
}

// ─── Images ─────────────────────────────────────────────────────────────────

export type ImageModality =
  | 'periapical' | 'bitewing' | 'opg' | 'cephalometric' | 'cbct' | 'intraoral_photo' | 'extraoral_photo' | 'scan_3d' | 'other';

export interface DentalImage {
  id: string;
  patientId: string;
  encounterId: string | null;
  modality: ImageModality;
  teeth: number[];
  takenAt: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  doseValue: number | null;
  doseUnit: string | null;
  notes: string | null;
  status: 'active' | 'entered_in_error';
  statusReason: string | null;
  uploadedBy: string | null;
  createdAt: string;
  /** Core file URL, e.g. /api/v1/files/plugin-dental/...; fetch it with the API client (it needs auth headers). */
  url: string;
  previewable: boolean;
}

export interface ImageReference {
  modalities: ImageModality[];
  extensions: string[];
  maxBytes: number;
}

// ─── Treatment plans ──────────────────────────────────────────────────────────

export type PlanStatus =
  | 'draft' | 'pending_approval' | 'approved' | 'presented' | 'accepted' | 'partially_accepted' | 'declined'
  | 'in_progress' | 'completed' | 'superseded' | 'cancelled';
export type PlanItemStatus = 'proposed' | 'accepted' | 'declined' | 'deferred' | 'ordered' | 'completed' | 'cancelled';
export type PlanDecision = 'accepted' | 'declined' | 'deferred';
export type PlanUrgency = 'urgent' | 'soon' | 'routine' | 'elective';

export interface TreatmentPlan {
  id: string;
  patientId: string;
  planGroupId: string;
  version: number;
  supersedesId: string | null;
  encounterId: string | null;
  title: string;
  notes: string | null;
  status: PlanStatus;
  phases: Array<{ phase: number; name: string }>;
  currency: string;
  estimateStale: boolean;
  totalMinMinor: number;
  totalMaxMinor: number;
  acceptedMinor: number;
  estimatedAt: string | null;
  approvalRequired: boolean;
  submittedAt: string | null;
  approvedAt: string | null;
  approvedBy: string | null;
  presentedAt: string | null;
  decidedAt: string | null;
  statusReason: string | null;
  createdAt: string;
  updatedAt: string;
  itemCount?: number;
  patientName?: string;
  mrn?: string;
}

export interface TreatmentPlanItem {
  id: string;
  planId: string;
  catalogId: string;
  diagnosisId: string | null;
  procedureId: string | null;
  code: string;
  name: string;
  toothScope: string;
  teeth: number[];
  surfaces: string;
  quadrant: number | null;
  arch: 'upper' | 'lower' | null;
  phase: number;
  sequence: number;
  urgency: PlanUrgency;
  alternativeGroup: string | null;
  status: PlanItemStatus;
  notes: string | null;
  unitPriceMinor: number | null;
  priceSource: 'fee_schedule' | 'list_price' | 'manual' | 'none' | null;
  discountMinor: number;
  quantity: number;
  grossMinor: number;
  netMinor: number;
}

export interface PlanTotals {
  totalMinMinor: number;
  totalMaxMinor: number;
  acceptedMinor: number;
  completedMinor: number;
  unpricedItems: number;
  phases: Array<{ phase: number; totalMinMinor: number; totalMaxMinor: number }>;
}

export interface PlanEvent {
  id: string;
  itemId: string | null;
  event: string;
  fromStatus: string | null;
  toStatus: string | null;
  reason: string | null;
  data: Record<string, unknown> | null;
  actorId: string | null;
  createdAt: string;
}

export interface TreatmentPlanDetail extends TreatmentPlan {
  items: TreatmentPlanItem[];
  totals: PlanTotals;
  events: PlanEvent[];
  versions: Array<{ id: string; version: number; status: PlanStatus; createdAt: string }>;
  warnings?: string[];
}

export interface NewPlanItem {
  catalogId: string;
  teeth: number[];
  surfaces?: string;
  quadrant?: number;
  arch?: 'upper' | 'lower';
  diagnosisId?: string;
  notes?: string;
  phase?: number;
  urgency?: PlanUrgency;
  alternativeGroup?: string | null;
  discountMinor?: number;
  unitPriceMinor?: number | null;
}

// ─── Consent ──────────────────────────────────────────────────────────────────

export interface ConsentTemplateView {
  templateCode: string;
  consentType: string;
  version: number;
  requiresWitness: boolean;
  language: string;
  title: string;
  description: string;
  content: string;
  legalText: string;
  languages: string[];
  catalogCodes: string[];
  /** With a plan: the plan's procedure codes this template covers. */
  planProcedureCodes: string[] | null;
  capturedForPlan: boolean;
}

export interface ConsentReference {
  languages: string[];
  guardianRelations: string[];
  maxSignatureBytes: number;
  /** Below this age a parent or guardian signs (config dental.consent.minor_age_years). */
  minorAgeYears: number;
}

export interface DentalConsent {
  id: string;
  patientId: string;
  patientConsentId: string | null;
  planId: string | null;
  encounterId: string | null;
  templateCode: string;
  templateVersion: number;
  consentType: string;
  language: string;
  title: string;
  procedureCodes: string[];
  contentHash: string;
  photoUseConsent: boolean;
  signer: 'patient' | 'guardian';
  guardianName: string | null;
  guardianRelation: string | null;
  guardianIdNumber: string | null;
  witnessStaffId: string | null;
  status: 'granted' | 'revoked';
  revokedAt: string | null;
  revokeReason: string | null;
  capturedBy: string | null;
  capturedAt: string;
  signatureUrl: string;
  witnessSignatureUrl: string | null;
  template?: Omit<ConsentTemplateView, 'catalogCodes' | 'planProcedureCodes' | 'capturedForPlan'> | null;
}

// ─── Billing ────────────────────────────────────────────────────────────────

export interface ChargeLine {
  id: string;
  date: string | null;
  description: string;
  amountMinor: number | null;
  /** RCM charge status: unbilled | invoiced | … */
  status: string;
  /** Raised for a dental procedure or lab case. */
  dental: boolean;
  notes: string | null;
}

export interface UnchargedProcedure {
  id: string;
  encounterId: string;
  code: string;
  name: string;
  teeth: number[];
  surfaces: string;
  quadrant: number | null;
  arch: 'upper' | 'lower' | null;
  completedAt: string | null;
  chargeStatus: string;
  chargeError: string | null;
}

export interface UnchargedLabCase {
  id: string;
  caseNumber: string;
  workType: string;
  teeth: number[];
  status: string;
  receivedAt: string | null;
  labFeeMinor: number;
  currency: string;
  chargeStatus: string;
  chargeError: string | null;
}

export interface FinancialSummary {
  currency: string;
  /** Set when RCM could not be reached: charges and ledger are then empty. */
  rcmError: string | null;
  /** Null until RCM has ledger entries (invoices, receipts) for the patient. Negative balance = credit. */
  ledger: { balanceMinor: number | null; currency: string | null; totalDebitsMinor: number | null; totalCreditsMinor: number | null } | null;
  charges: {
    unbilledMinor: number;
    invoicedMinor: number;
    dentalUnbilledMinor: number;
    dentalInvoicedMinor: number;
    recent: ChargeLine[];
  };
  plans: Array<{ planId: string; title: string; version: number; status: string; currency: string; remainingMinor: number; completedMinor: number }>;
  plannedRemainingMinor: number;
  notCharged: { procedures: UnchargedProcedure[]; labCases: UnchargedLabCase[] };
}

// ─── Prescriptions ──────────────────────────────────────────────────────────

export interface RxLine {
  medicationId?: string | null;
  drugName: string;
  genericName?: string | null;
  dosage: string;
  route: string;
  frequency: string;
  duration?: string | null;
  quantity?: string | null;
  instructions?: string | null;
}

export interface RxTemplate {
  code: string;
  name: string;
  indication: string | null;
  items: Array<RxLine & { medicationCode?: string }>;
  instructionCodes: string[];
}

export interface RxReference {
  languages: string[];
  routes: string[];
  templates: RxTemplate[];
  instructions: Array<{ code: string; category: string; title: string; languages: string[] }>;
}

export interface RxMedication {
  id: string;
  medicationName: string;
  genericName: string | null;
  brandName: string | null;
  code: string | null;
  codeSystem: string | null;
  dosageForm: string | null;
  strength: string | null;
  route: string | null;
  drugClass: string | null;
  controlledSubstance: boolean | null;
  defaultFrequency: string | null;
  defaultDuration: string | null;
  contraindications: string[] | null;
  interactions: string[] | null;
}

export interface RxWarning {
  key: string;
  severity: 'high' | 'moderate';
  drug: string;
  message: string;
}

export interface RxCheck {
  warnings: RxWarning[];
  context: { alerts: string[]; allergies: string[]; currentMedications: string[] };
}

export interface NewRx {
  items: RxLine[];
  templateCode?: string;
  instructionCodes?: string[];
  language?: string;
  prescriberStaffId?: string;
  prescriberName?: string;
  notes?: string;
  acknowledgedWarnings?: string[];
}

export interface RxIssue {
  id: string;
  patientId: string;
  encounterId: string;
  prescriptionId: string | null;
  prescriptionNumber: string | null;
  /** Status of the core prescription (active, cancelled, dispensed, …). */
  prescriptionStatus: string | null;
  templateCode: string | null;
  items: RxLine[];
  warnings: RxWarning[];
  acknowledgedWarnings: string[];
  instructionCodes: string[];
  language: string;
  prescriberStaffId: string;
  notes: string | null;
  issuedBy: string | null;
  issuedAt: string;
}

export interface RxIssueDetail extends RxIssue {
  patient: { id: string; mrn: string; displayName: string; ageYears: number | null };
  instructions: Array<{ code: string; category: string; language: string; title: string; body: string }>;
}

// ─── Lab cases ──────────────────────────────────────────────────────────────

export type LabAction = 'edit' | 'send' | 'receive' | 'try_in' | 'fit' | 'remake' | 'cancel';

export interface LabReference {
  workTypes: string[];
  materials: string[];
  shades: string[];
  statuses: string[];
}

export interface LabVendor {
  id: string;
  name: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  turnaroundDays: number;
  active: boolean;
  openCases: number | string;
}

export interface LabCase {
  id: string;
  caseNumber: string;
  patientId: string;
  encounterId: string | null;
  procedureId: string | null;
  vendorId: string;
  remakeOfId: string | null;
  workType: string;
  teeth: number[];
  shade: string | null;
  material: string | null;
  instructions: string | null;
  dueDate: string | null;
  status: string;
  statusReason: string | null;
  sentAt: string | null;
  receivedAt: string | null;
  triedInAt: string | null;
  fittedAt: string | null;
  labFeeMinor: number;
  currency: string;
  chargeId: string | null;
  chargeStatus: string;
  chargeError: string | null;
  vendorName: string;
  vendorPhone: string | null;
  vendorEmail: string | null;
  patientName: string;
  mrn: string;
  procedureCode: string | null;
  procedureName: string | null;
  overdue: boolean;
  actions: LabAction[];
  createdAt: string;
}

export interface LabCaseDetail extends LabCase {
  events: Array<{ id: string; event: string; fromStatus: string | null; toStatus: string | null; reason: string | null; actorId: string | null; createdAt: string }>;
  remakes: Array<{ id: string; caseNumber: string; status: string }>;
}

export interface LabCaseInput {
  vendorId?: string;
  procedureId?: string;
  encounterId?: string;
  workType?: string;
  teeth?: number[];
  shade?: string | null;
  material?: string | null;
  instructions?: string | null;
  dueDate?: string | null;
  labFeeMinor?: number;
}

export interface LabWorklistQuery {
  status?: string;
  vendorId?: string;
  overdue?: boolean;
  search?: string;
  page?: number;
  limit?: number;
}
export * from './scheduling';
