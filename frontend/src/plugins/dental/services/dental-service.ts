import { clinicalClient } from '@/lib/api/client';
import type {
  ClinicalReference, CompletionItem, ConsentReference, ConsentTemplateView, DentalConsent, DentalDiagnosis, DentalImage,
  DentalProcedure, DentalProcedureDetail, ImageReference, NewDiagnosis, NewPlanItem, NewProcedure, PlanDecision,
  TreatmentPlan, TreatmentPlanDetail,
} from '../types';
import type {
  FinancialSummary, LabCase, LabCaseDetail, LabCaseInput, LabReference, LabVendor, LabWorklistQuery, NewRx, RxCheck, RxIssue,
  RxIssueDetail, RxLine, RxMedication, RxReference,
} from '../types';
import type {
  AlertReview, CatalogItem, ChartCodeDefinition, ChartComparison, ChartEntry, ChartSnapshot, DentalReference, MedicalAlert,
  NewChartEntry, Paged, PatientAlerts, PatientChart, PerioComparison, PerioExam, PerioExamDetail, PerioSummary, SiteRecord,
  ToothRecordInput, ToothStatus,
} from '../types';

const BASE_URL = '/plugins/dental';

export interface CatalogQuery {
  category?: string;
  search?: string;
  includeInactive?: boolean;
  page?: number;
  limit?: number;
}

export const dentalService = {
  async getReference(): Promise<DentalReference> {
    const { data } = await clinicalClient.get(`${BASE_URL}/catalog/reference`);
    return data.data;
  },

  async listCatalog(params: CatalogQuery): Promise<Paged<CatalogItem>> {
    const { data } = await clinicalClient.get(`${BASE_URL}/catalog/procedures`, { params });
    return data;
  },

  async createCatalogItem(item: Partial<CatalogItem>): Promise<CatalogItem> {
    const { data } = await clinicalClient.post(`${BASE_URL}/catalog/procedures`, item);
    return data.data;
  },

  async updateCatalogItem(id: string, item: Partial<CatalogItem>): Promise<CatalogItem> {
    const { data } = await clinicalClient.put(`${BASE_URL}/catalog/procedures/${id}`, item);
    return data.data;
  },

  async getPatientAlerts(patientId: string): Promise<PatientAlerts> {
    const { data } = await clinicalClient.get(`${BASE_URL}/patients/${patientId}/alerts`);
    return data.data;
  },

  async saveAlert(patientId: string, alert: { code: string; severity?: string; note?: string; active?: boolean }): Promise<MedicalAlert> {
    const { data } = await clinicalClient.post(`${BASE_URL}/patients/${patientId}/alerts`, alert);
    return data.data;
  },

  async updateAlert(id: string, patch: { severity?: string; note?: string | null; active?: boolean }): Promise<MedicalAlert> {
    const { data } = await clinicalClient.patch(`${BASE_URL}/alerts/${id}`, patch);
    return data.data;
  },

  async reviewAlerts(patientId: string, body: { notes?: string; encounterId?: string }): Promise<AlertReview> {
    const { data } = await clinicalClient.post(`${BASE_URL}/patients/${patientId}/alerts/review`, body);
    return data.data;
  },

  // Chart
  async getChartCodes(): Promise<ChartCodeDefinition[]> {
    const { data } = await clinicalClient.get(`${BASE_URL}/chart/codes`);
    return data.data;
  },

  async getChart(patientId: string, asOf?: string): Promise<PatientChart> {
    const { data } = await clinicalClient.get(`${BASE_URL}/patients/${patientId}/chart`, { params: asOf ? { asOf } : undefined });
    return data.data;
  },

  async getChartHistory(patientId: string, tooth?: number): Promise<ChartEntry[]> {
    const { data } = await clinicalClient.get(`${BASE_URL}/patients/${patientId}/chart/history`, { params: tooth ? { tooth } : undefined });
    return data.data;
  },

  async addChartEntries(patientId: string, entries: NewChartEntry[], encounterId?: string): Promise<ChartEntry[]> {
    const { data } = await clinicalClient.post(`${BASE_URL}/patients/${patientId}/chart/entries`, { entries, encounterId });
    return data.data;
  },

  async closeChartEntry(id: string, action: 'resolve' | 'entered-in-error', reason?: string): Promise<ChartEntry> {
    const { data } = await clinicalClient.post(`${BASE_URL}/chart/entries/${id}/${action}`, { reason });
    return data.data;
  },

  async setToothStatus(patientId: string, tooth: number, status: ToothStatus | null) {
    const { data } = await clinicalClient.put(`${BASE_URL}/patients/${patientId}/chart/teeth/${tooth}/status`, { status });
    return data.data as Array<{ tooth: number; status: ToothStatus }>;
  },

  async listSnapshots(patientId: string): Promise<ChartSnapshot[]> {
    const { data } = await clinicalClient.get(`${BASE_URL}/patients/${patientId}/chart/snapshots`);
    return data.data;
  },

  async createSnapshot(patientId: string, label: string, encounterId?: string): Promise<ChartSnapshot> {
    const { data } = await clinicalClient.post(`${BASE_URL}/patients/${patientId}/chart/snapshots`, { label, encounterId });
    return data.data;
  },

  async compareChart(patientId: string, from: string, to?: string): Promise<ChartComparison> {
    const { data } = await clinicalClient.get(`${BASE_URL}/patients/${patientId}/chart/compare`, { params: { from, to } });
    return data.data;
  },

  // Perio
  async listPerioExams(patientId: string): Promise<PerioExam[]> {
    const { data } = await clinicalClient.get(`${BASE_URL}/patients/${patientId}/perio-exams`);
    return data.data;
  },

  async createPerioExam(patientId: string, body: { encounterId?: string; notes?: string } = {}): Promise<PerioExamDetail> {
    const { data } = await clinicalClient.post(`${BASE_URL}/patients/${patientId}/perio-exams`, body);
    return data.data;
  },

  async getPerioExam(id: string): Promise<PerioExamDetail> {
    const { data } = await clinicalClient.get(`${BASE_URL}/perio-exams/${id}`);
    return data.data;
  },

  async savePerioSites(id: string, sites: SiteRecord[]): Promise<{ saved: number; summary: PerioSummary }> {
    const { data } = await clinicalClient.put(`${BASE_URL}/perio-exams/${id}/sites`, { sites });
    return data.data;
  },

  async savePerioTeeth(id: string, teeth: ToothRecordInput[]): Promise<{ saved: number; summary: PerioSummary }> {
    const { data } = await clinicalClient.put(`${BASE_URL}/perio-exams/${id}/teeth`, { teeth });
    return data.data;
  },

  async finalizePerioExam(id: string): Promise<PerioExamDetail> {
    const { data } = await clinicalClient.post(`${BASE_URL}/perio-exams/${id}/finalize`);
    return data.data;
  },

  async deletePerioExam(id: string): Promise<void> {
    await clinicalClient.delete(`${BASE_URL}/perio-exams/${id}`);
  },

  async comparePerio(patientId: string, from: string, to: string): Promise<PerioComparison> {
    const { data } = await clinicalClient.get(`${BASE_URL}/patients/${patientId}/perio-exams/compare`, { params: { from, to } });
    return data.data;
  },

  // Clinical
  async getClinicalReference(): Promise<ClinicalReference> {
    const { data } = await clinicalClient.get(`${BASE_URL}/clinical/reference`);
    return data.data;
  },

  async listDiagnoses(patientId: string, params: { encounterId?: string; tooth?: number; status?: string } = {}): Promise<DentalDiagnosis[]> {
    const { data } = await clinicalClient.get(`${BASE_URL}/patients/${patientId}/diagnoses`, { params });
    return data.data;
  },

  async addDiagnosis(patientId: string, body: NewDiagnosis): Promise<DentalDiagnosis> {
    const { data } = await clinicalClient.post(`${BASE_URL}/patients/${patientId}/diagnoses`, body);
    return data.data;
  },

  async updateDiagnosis(id: string, body: { teeth?: number[]; notes?: string | null; status?: 'active' | 'resolved' }): Promise<DentalDiagnosis> {
    const { data } = await clinicalClient.patch(`${BASE_URL}/diagnoses/${id}`, body);
    return data.data;
  },

  async diagnosisEnteredInError(id: string, reason: string): Promise<DentalDiagnosis> {
    const { data } = await clinicalClient.post(`${BASE_URL}/diagnoses/${id}/entered-in-error`, { reason });
    return data.data;
  },

  async listProcedures(patientId: string, params: { encounterId?: string; status?: string; tooth?: number } = {}): Promise<DentalProcedure[]> {
    const { data } = await clinicalClient.get(`${BASE_URL}/patients/${patientId}/procedures`, { params });
    return data.data;
  },

  async getProcedure(id: string): Promise<DentalProcedureDetail> {
    const { data } = await clinicalClient.get(`${BASE_URL}/procedures/${id}`);
    return data.data;
  },

  async addProcedure(patientId: string, body: NewProcedure): Promise<DentalProcedure> {
    const { data } = await clinicalClient.post(`${BASE_URL}/patients/${patientId}/procedures`, body);
    return data.data;
  },

  async completeProcedures(patientId: string, items: CompletionItem[]): Promise<DentalProcedureDetail[]> {
    const { data } = await clinicalClient.post(`${BASE_URL}/patients/${patientId}/procedures/complete`, { items });
    return data.data;
  },

  async cancelProcedure(id: string, reason: string): Promise<DentalProcedure> {
    const { data } = await clinicalClient.post(`${BASE_URL}/procedures/${id}/cancel`, { reason });
    return data.data;
  },

  // Images
  async getImageReference(): Promise<ImageReference> {
    const { data } = await clinicalClient.get(`${BASE_URL}/images/reference`);
    return data.data;
  },

  async listImages(patientId: string, params: { tooth?: number; modality?: string; encounterId?: string } = {}): Promise<DentalImage[]> {
    const { data } = await clinicalClient.get(`${BASE_URL}/patients/${patientId}/images`, { params });
    return data.data;
  },

  async uploadImage(patientId: string, form: FormData, onProgress?: (percent: number) => void): Promise<DentalImage> {
    const { data } = await clinicalClient.post(`${BASE_URL}/patients/${patientId}/images`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (e) => { if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100)); },
    });
    return data.data;
  },

  async updateImage(id: string, body: Partial<Pick<DentalImage, 'modality' | 'teeth' | 'takenAt' | 'doseValue' | 'doseUnit' | 'notes'>>): Promise<DentalImage> {
    const { data } = await clinicalClient.patch(`${BASE_URL}/images/${id}`, body);
    return data.data;
  },

  async imageEnteredInError(id: string, reason: string): Promise<DentalImage> {
    const { data } = await clinicalClient.post(`${BASE_URL}/images/${id}/entered-in-error`, { reason });
    return data.data;
  },

  /**
   * The image file as a Blob. Core /files needs the Authorization and tenant
   * headers, so files are fetched through the API client (a plain link or
   * window.open would be refused).
   */
  /** Any core /files URL as a Blob (images, consent signatures). */
  async imageBlob(image: Pick<DentalImage, 'url'>): Promise<Blob> {
    const path = image.url.replace(/^\/api\/v1/, '');
    const { data } = await clinicalClient.get(path, { responseType: 'blob' });
    return data as Blob;
  },

  // ─── Treatment plans ──────────────────────────────────────────────────────

  async listPlans(patientId: string, params: { includeSuperseded?: boolean } = {}): Promise<TreatmentPlan[]> {
    const { data } = await clinicalClient.get(`${BASE_URL}/patients/${patientId}/plans`, {
      params: params.includeSuperseded ? { includeSuperseded: 'true' } : {},
    });
    return data.data;
  },

  async pendingPlans(): Promise<TreatmentPlan[]> {
    const { data } = await clinicalClient.get(`${BASE_URL}/plans/pending-approval`);
    return data.data;
  },

  async getPlan(id: string): Promise<TreatmentPlanDetail> {
    const { data } = await clinicalClient.get(`${BASE_URL}/plans/${id}`);
    return data.data;
  },

  async createPlan(patientId: string, body: { title: string; notes?: string; encounterId?: string; phases?: Array<{ name: string }> }): Promise<TreatmentPlanDetail> {
    const { data } = await clinicalClient.post(`${BASE_URL}/patients/${patientId}/plans`, body);
    return data.data;
  },

  async updatePlan(id: string, body: { title?: string; notes?: string | null; phases?: Array<{ name: string }> }): Promise<TreatmentPlanDetail> {
    const { data } = await clinicalClient.patch(`${BASE_URL}/plans/${id}`, body);
    return data.data;
  },

  async addPlanItem(planId: string, item: NewPlanItem): Promise<TreatmentPlanDetail> {
    const { data } = await clinicalClient.post(`${BASE_URL}/plans/${planId}/items`, item);
    return data.data;
  },

  async updatePlanItem(itemId: string, item: Partial<NewPlanItem>): Promise<TreatmentPlanDetail> {
    const { data } = await clinicalClient.patch(`${BASE_URL}/plan-items/${itemId}`, item);
    return data.data;
  },

  async removePlanItem(itemId: string): Promise<TreatmentPlanDetail> {
    const { data } = await clinicalClient.delete(`${BASE_URL}/plan-items/${itemId}`);
    return data.data;
  },

  /** estimate | submit | approve | reject | present | revise | cancel (reject, revise and cancel take a reason). */
  async planAction(id: string, action: 'estimate' | 'submit' | 'approve' | 'reject' | 'present' | 'revise' | 'cancel', reason?: string): Promise<TreatmentPlanDetail> {
    const { data } = await clinicalClient.post(`${BASE_URL}/plans/${id}/${action}`, reason === undefined ? {} : { reason });
    return data.data;
  },

  async planDecisions(id: string, decisions: Array<{ itemId: string; decision: PlanDecision }>): Promise<TreatmentPlanDetail> {
    const { data } = await clinicalClient.post(`${BASE_URL}/plans/${id}/decisions`, { decisions });
    return data.data;
  },

  async orderPlanItem(itemId: string, body: { encounterId: string; notes?: string }): Promise<{ plan: TreatmentPlanDetail; procedure: DentalProcedure }> {
    const { data } = await clinicalClient.post(`${BASE_URL}/plan-items/${itemId}/order`, body);
    return data.data;
  },

  // ─── Consent ──────────────────────────────────────────────────────────────

  async getConsentReference(): Promise<ConsentReference> {
    const { data } = await clinicalClient.get(`${BASE_URL}/consent/reference`);
    return data.data;
  },

  async consentTemplates(params: { planId?: string; language?: string }): Promise<{ templates: ConsentTemplateView[]; missingTemplates: string[] }> {
    const { data } = await clinicalClient.get(`${BASE_URL}/consent/templates`, { params });
    return data.data;
  },

  async listConsents(patientId: string, params: { planId?: string } = {}): Promise<DentalConsent[]> {
    const { data } = await clinicalClient.get(`${BASE_URL}/patients/${patientId}/consents`, { params });
    return data.data;
  },

  async getConsent(id: string): Promise<DentalConsent> {
    const { data } = await clinicalClient.get(`${BASE_URL}/consents/${id}`);
    return data.data;
  },

  /** multipart: consent fields plus `signature` (and `witnessSignature`) PNG blobs. */
  async captureConsent(patientId: string, form: FormData): Promise<DentalConsent> {
    const { data } = await clinicalClient.post(`${BASE_URL}/patients/${patientId}/consents`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return data.data;
  },

  async revokeConsent(id: string, reason: string): Promise<DentalConsent> {
    const { data } = await clinicalClient.post(`${BASE_URL}/consents/${id}/revoke`, { reason });
    return data.data;
  },

  // ─── Billing ──────────────────────────────────────────────────────────────

  async postProcedureCharge(id: string): Promise<DentalProcedure> {
    const { data } = await clinicalClient.post(`${BASE_URL}/procedures/${id}/post-charge`, {});
    return data.data;
  },

  async financialSummary(patientId: string): Promise<FinancialSummary> {
    const { data } = await clinicalClient.get(`${BASE_URL}/patients/${patientId}/financial-summary`);
    return data.data;
  },

  // ─── Prescriptions ────────────────────────────────────────────────────────

  async rxReference(): Promise<RxReference> {
    const { data } = await clinicalClient.get(`${BASE_URL}/rx/reference`);
    return data.data;
  },

  async searchMedications(search: string): Promise<RxMedication[]> {
    const { data } = await clinicalClient.get(`${BASE_URL}/rx/medications`, { params: { search } });
    return data.data;
  },

  async checkRx(patientId: string, items: Array<Pick<RxLine, 'medicationId' | 'drugName' | 'genericName'>>): Promise<RxCheck> {
    const { data } = await clinicalClient.post(`${BASE_URL}/patients/${patientId}/rx/check`, { items });
    return data.data;
  },

  async issueRx(encounterId: string, rx: NewRx): Promise<RxIssueDetail> {
    const { data } = await clinicalClient.post(`${BASE_URL}/encounters/${encounterId}/rx`, rx);
    return data.data;
  },

  async listRx(patientId: string, params: { encounterId?: string } = {}): Promise<RxIssue[]> {
    const { data } = await clinicalClient.get(`${BASE_URL}/patients/${patientId}/rx`, { params });
    return data.data;
  },

  async getRx(id: string): Promise<RxIssueDetail> {
    const { data } = await clinicalClient.get(`${BASE_URL}/rx/${id}`);
    return data.data;
  },

  // ─── Lab cases ────────────────────────────────────────────────────────────

  async labReference(): Promise<LabReference> {
    const { data } = await clinicalClient.get(`${BASE_URL}/lab/reference`);
    return data.data;
  },

  async labVendors(includeInactive = false): Promise<LabVendor[]> {
    const { data } = await clinicalClient.get(`${BASE_URL}/lab/vendors`, { params: includeInactive ? { includeInactive: 'true' } : {} });
    return data.data;
  },

  async saveLabVendor(id: string | undefined, vendor: Partial<LabVendor>): Promise<LabVendor> {
    const { data } = id
      ? await clinicalClient.patch(`${BASE_URL}/lab/vendors/${id}`, vendor)
      : await clinicalClient.post(`${BASE_URL}/lab/vendors`, vendor);
    return data.data;
  },

  async labWorklist(q: LabWorklistQuery): Promise<{ items: LabCase[]; total: number; page: number; limit: number }> {
    const params = { ...q, overdue: q.overdue ? 'true' : undefined };
    const { data } = await clinicalClient.get(`${BASE_URL}/lab-cases`, { params });
    return data.data;
  },

  async patientLabCases(patientId: string): Promise<LabCase[]> {
    const { data } = await clinicalClient.get(`${BASE_URL}/patients/${patientId}/lab-cases`);
    return data.data;
  },

  async getLabCase(id: string): Promise<LabCaseDetail> {
    const { data } = await clinicalClient.get(`${BASE_URL}/lab-cases/${id}`);
    return data.data;
  },

  async createLabCase(patientId: string, body: LabCaseInput): Promise<LabCase> {
    const { data } = await clinicalClient.post(`${BASE_URL}/patients/${patientId}/lab-cases`, body);
    return data.data;
  },

  async updateLabCase(id: string, body: LabCaseInput): Promise<LabCase> {
    const { data } = await clinicalClient.patch(`${BASE_URL}/lab-cases/${id}`, body);
    return data.data;
  },

  /** send (optional dueDate) | receive | try-in | fit | remake (reason) | cancel (reason) | post-charge. */
  async labAction(id: string, action: 'send' | 'receive' | 'try-in' | 'fit' | 'remake' | 'cancel' | 'post-charge', body: Record<string, unknown> = {}): Promise<LabCase> {
    const { data } = await clinicalClient.post(`${BASE_URL}/lab-cases/${id}/${action}`, body);
    return data.data;
  },
};
