import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { dentalService, type CatalogQuery } from '../services/dental-service';
import type {
  CatalogItem, CompletionItem, DentalImage, NewChartEntry, NewDiagnosis, NewPlanItem, NewProcedure, PlanDecision, SiteRecord,
  ToothRecordInput, ToothStatus, TreatmentPlanDetail,
} from '../types';
import type { LabCase, LabCaseInput, LabVendor, LabWorklistQuery, NewRx, RxLine } from '../types';

export const dentalKeys = {
  all: ['dental'] as const,
  reference: () => [...dentalKeys.all, 'reference'] as const,
  catalog: (q: CatalogQuery) => [...dentalKeys.all, 'catalog', q] as const,
  alerts: (patientId: string) => [...dentalKeys.all, 'alerts', patientId] as const,
  chartCodes: () => [...dentalKeys.all, 'chart-codes'] as const,
  chart: (patientId: string, asOf?: string) => [...dentalKeys.all, 'chart', patientId, asOf ?? 'now'] as const,
  chartAll: (patientId: string) => [...dentalKeys.all, 'chart', patientId] as const,
  history: (patientId: string, tooth?: number) => [...dentalKeys.all, 'chart', patientId, 'history', tooth ?? 'all'] as const,
  snapshots: (patientId: string) => [...dentalKeys.all, 'chart', patientId, 'snapshots'] as const,
  compare: (patientId: string, from: string, to: string) => [...dentalKeys.all, 'chart', patientId, 'compare', from, to] as const,
  perioList: (patientId: string) => [...dentalKeys.all, 'perio', patientId] as const,
  perioExam: (id: string) => [...dentalKeys.all, 'perio-exam', id] as const,
  perioCompare: (patientId: string, from: string, to: string) => [...dentalKeys.all, 'perio', patientId, 'compare', from, to] as const,
  clinicalReference: () => [...dentalKeys.all, 'clinical-reference'] as const,
  diagnoses: (patientId: string) => [...dentalKeys.all, 'diagnoses', patientId] as const,
  procedures: (patientId: string) => [...dentalKeys.all, 'procedures', patientId] as const,
  procedure: (id: string) => [...dentalKeys.all, 'procedure', id] as const,
  imageReference: () => [...dentalKeys.all, 'image-reference'] as const,
  images: (patientId: string) => [...dentalKeys.all, 'images', patientId] as const,
  imageBlob: (id: string) => [...dentalKeys.all, 'image-blob', id] as const,
  plans: (patientId: string) => [...dentalKeys.all, 'plans', patientId] as const,
  plan: (id: string) => [...dentalKeys.all, 'plan', id] as const,
  pendingPlans: () => [...dentalKeys.all, 'plans-pending'] as const,
  consentReference: () => [...dentalKeys.all, 'consent-reference'] as const,
  consentTemplates: (planId?: string, language?: string) => [...dentalKeys.all, 'consent-templates', planId ?? 'all', language ?? 'en'] as const,
  consents: (patientId: string) => [...dentalKeys.all, 'consents', patientId] as const,
  consent: (id: string) => [...dentalKeys.all, 'consent', id] as const,
  financial: (patientId: string) => [...dentalKeys.all, 'financial', patientId] as const,
  rxReference: () => [...dentalKeys.all, 'rx-reference'] as const,
  medications: (search: string) => [...dentalKeys.all, 'medications', search] as const,
  rxCheck: (patientId: string, items: unknown) => [...dentalKeys.all, 'rx-check', patientId, items] as const,
  rxList: (patientId: string) => [...dentalKeys.all, 'rx', patientId] as const,
  rx: (id: string) => [...dentalKeys.all, 'rx-issue', id] as const,
  labReference: () => [...dentalKeys.all, 'lab-reference'] as const,
  labVendors: (includeInactive: boolean) => [...dentalKeys.all, 'lab-vendors', includeInactive] as const,
  labWorklist: (q: LabWorklistQuery) => [...dentalKeys.all, 'lab-cases', 'worklist', q] as const,
  labCases: (patientId: string) => [...dentalKeys.all, 'lab-cases', 'patient', patientId] as const,
  labCase: (id: string) => [...dentalKeys.all, 'lab-case', id] as const,
};

export function useDentalReference() {
  return useQuery({ queryKey: dentalKeys.reference(), queryFn: () => dentalService.getReference(), staleTime: 60 * 60_000 });
}

export function useDentalCatalog(q: CatalogQuery) {
  return useQuery({ queryKey: dentalKeys.catalog(q), queryFn: () => dentalService.listCatalog(q), placeholderData: (prev) => prev });
}

export function useSaveCatalogItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, item }: { id?: string; item: Partial<CatalogItem> }) =>
      id ? dentalService.updateCatalogItem(id, item) : dentalService.createCatalogItem(item),
    onSuccess: () => qc.invalidateQueries({ queryKey: [...dentalKeys.all, 'catalog'] }),
  });
}

export function usePatientAlerts(patientId: string) {
  return useQuery({ queryKey: dentalKeys.alerts(patientId), queryFn: () => dentalService.getPatientAlerts(patientId), enabled: !!patientId });
}

export function useSaveAlert(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { id?: string; code: string; severity?: string; note?: string | null; active?: boolean }) =>
      a.id
        ? dentalService.updateAlert(a.id, { severity: a.severity, note: a.note ?? null, active: a.active })
        : dentalService.saveAlert(patientId, { code: a.code, severity: a.severity, note: a.note ?? undefined, active: a.active }),
    onSuccess: () => qc.invalidateQueries({ queryKey: dentalKeys.alerts(patientId) }),
  });
}

export function useReviewAlerts(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (notes?: string) => dentalService.reviewAlerts(patientId, { notes }),
    onSuccess: () => qc.invalidateQueries({ queryKey: dentalKeys.alerts(patientId) }),
  });
}

// ─── Chart ──────────────────────────────────────────────────────────────────

export function useChartCodes() {
  return useQuery({ queryKey: dentalKeys.chartCodes(), queryFn: () => dentalService.getChartCodes(), staleTime: 60 * 60_000 });
}

export function usePatientChart(patientId: string, asOf?: string) {
  return useQuery({ queryKey: dentalKeys.chart(patientId, asOf), queryFn: () => dentalService.getChart(patientId, asOf), enabled: !!patientId });
}

export function useChartHistory(patientId: string, tooth?: number, enabled = true) {
  return useQuery({
    queryKey: dentalKeys.history(patientId, tooth),
    queryFn: () => dentalService.getChartHistory(patientId, tooth),
    enabled: !!patientId && enabled,
  });
}

export function useAddChartEntries(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ entries, encounterId }: { entries: NewChartEntry[]; encounterId?: string }) =>
      dentalService.addChartEntries(patientId, entries, encounterId),
    onSuccess: () => qc.invalidateQueries({ queryKey: dentalKeys.chartAll(patientId) }),
  });
}

export function useCloseChartEntry(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action, reason }: { id: string; action: 'resolve' | 'entered-in-error'; reason?: string }) =>
      dentalService.closeChartEntry(id, action, reason),
    onSuccess: () => qc.invalidateQueries({ queryKey: dentalKeys.chartAll(patientId) }),
  });
}

export function useSetToothStatus(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ tooth, status }: { tooth: number; status: ToothStatus | null }) => dentalService.setToothStatus(patientId, tooth, status),
    onSuccess: () => qc.invalidateQueries({ queryKey: dentalKeys.chartAll(patientId) }),
  });
}

export function useChartSnapshots(patientId: string) {
  return useQuery({ queryKey: dentalKeys.snapshots(patientId), queryFn: () => dentalService.listSnapshots(patientId), enabled: !!patientId });
}

export function useCreateSnapshot(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (label: string) => dentalService.createSnapshot(patientId, label),
    onSuccess: () => qc.invalidateQueries({ queryKey: dentalKeys.snapshots(patientId) }),
  });
}

export function useChartComparison(patientId: string, from: string, to: string) {
  return useQuery({
    queryKey: dentalKeys.compare(patientId, from, to),
    queryFn: () => dentalService.compareChart(patientId, from, to),
    enabled: !!patientId && !!from,
  });
}

// ─── Perio ──────────────────────────────────────────────────────────────────

export function usePerioExams(patientId: string) {
  return useQuery({ queryKey: dentalKeys.perioList(patientId), queryFn: () => dentalService.listPerioExams(patientId), enabled: !!patientId });
}

export function usePerioExam(id: string | null) {
  return useQuery({ queryKey: dentalKeys.perioExam(id ?? ''), queryFn: () => dentalService.getPerioExam(id!), enabled: !!id });
}

export function useCreatePerioExam(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => dentalService.createPerioExam(patientId),
    onSuccess: () => qc.invalidateQueries({ queryKey: dentalKeys.perioList(patientId) }),
  });
}

export function useSavePerio(patientId: string, examId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ sites, teeth }: { sites?: SiteRecord[]; teeth?: ToothRecordInput[] }) => {
      if (teeth?.length) await dentalService.savePerioTeeth(examId, teeth);
      if (sites?.length) await dentalService.savePerioSites(examId, sites);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: dentalKeys.perioExam(examId) });
      void qc.invalidateQueries({ queryKey: dentalKeys.perioList(patientId) });
    },
  });
}

export function usePerioExamAction(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, action }: { id: string; action: 'finalize' | 'delete' }): Promise<void> => {
      if (action === 'finalize') await dentalService.finalizePerioExam(id);
      else await dentalService.deletePerioExam(id);
    },
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: dentalKeys.perioExam(v.id) });
      void qc.invalidateQueries({ queryKey: dentalKeys.perioList(patientId) });
    },
  });
}

export function usePerioComparison(patientId: string, from: string, to: string) {
  return useQuery({
    queryKey: dentalKeys.perioCompare(patientId, from, to),
    queryFn: () => dentalService.comparePerio(patientId, from, to),
    enabled: !!patientId && !!from && !!to && from !== to,
  });
}

// ─── Clinical ───────────────────────────────────────────────────────────────

export function useClinicalReference() {
  return useQuery({ queryKey: dentalKeys.clinicalReference(), queryFn: () => dentalService.getClinicalReference(), staleTime: 60 * 60_000 });
}

export function useDiagnoses(patientId: string, params: { encounterId?: string; tooth?: number; status?: string } = {}) {
  return useQuery({
    queryKey: [...dentalKeys.diagnoses(patientId), params],
    queryFn: () => dentalService.listDiagnoses(patientId, params),
    enabled: !!patientId,
  });
}

export function useProcedures(patientId: string, params: { encounterId?: string; status?: string; tooth?: number } = {}) {
  return useQuery({
    queryKey: [...dentalKeys.procedures(patientId), params],
    queryFn: () => dentalService.listProcedures(patientId, params),
    enabled: !!patientId,
  });
}

export function useProcedure(id: string | null) {
  return useQuery({ queryKey: dentalKeys.procedure(id ?? ''), queryFn: () => dentalService.getProcedure(id!), enabled: !!id });
}

/** Refreshes everything a clinical change can touch: diagnoses, procedures and the chart. */
function useClinicalInvalidate(patientId: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: dentalKeys.diagnoses(patientId) });
    void qc.invalidateQueries({ queryKey: dentalKeys.procedures(patientId) });
    void qc.invalidateQueries({ queryKey: dentalKeys.chartAll(patientId) });
    void qc.invalidateQueries({ queryKey: [...dentalKeys.all, 'procedure'] });
    // Completing or cancelling a procedure ordered from a plan moves the plan on.
    void qc.invalidateQueries({ queryKey: dentalKeys.plans(patientId) });
    void qc.invalidateQueries({ queryKey: [...dentalKeys.all, 'plan'] });
    // Completion posts the charge.
    void qc.invalidateQueries({ queryKey: dentalKeys.financial(patientId) });
  };
}

export function useAddDiagnosis(patientId: string) {
  const refresh = useClinicalInvalidate(patientId);
  return useMutation({ mutationFn: (body: NewDiagnosis) => dentalService.addDiagnosis(patientId, body), onSuccess: refresh });
}

export function useDiagnosisAction(patientId: string) {
  const refresh = useClinicalInvalidate(patientId);
  return useMutation({
    mutationFn: (a: { id: string; action: 'resolve' | 'reactivate' } | { id: string; action: 'error'; reason: string }) =>
      a.action === 'error'
        ? dentalService.diagnosisEnteredInError(a.id, a.reason)
        : dentalService.updateDiagnosis(a.id, { status: a.action === 'resolve' ? 'resolved' : 'active' }),
    onSuccess: refresh,
  });
}

export function useAddProcedure(patientId: string) {
  const refresh = useClinicalInvalidate(patientId);
  return useMutation({ mutationFn: (body: NewProcedure) => dentalService.addProcedure(patientId, body), onSuccess: refresh });
}

export function useCompleteProcedures(patientId: string) {
  const refresh = useClinicalInvalidate(patientId);
  return useMutation({ mutationFn: (items: CompletionItem[]) => dentalService.completeProcedures(patientId, items), onSuccess: refresh });
}

export function useCancelProcedure(patientId: string) {
  const refresh = useClinicalInvalidate(patientId);
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => dentalService.cancelProcedure(id, reason), onSuccess: refresh });
}

// ─── Images ─────────────────────────────────────────────────────────────────

export function useImageReference() {
  return useQuery({ queryKey: dentalKeys.imageReference(), queryFn: () => dentalService.getImageReference(), staleTime: 60 * 60_000 });
}

export function useImages(patientId: string, params: { tooth?: number; modality?: string; encounterId?: string } = {}) {
  return useQuery({
    queryKey: [...dentalKeys.images(patientId), params],
    queryFn: () => dentalService.listImages(patientId, params),
    enabled: !!patientId,
  });
}

export function useUploadImage(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ form, onProgress }: { form: FormData; onProgress?: (p: number) => void }) => dentalService.uploadImage(patientId, form, onProgress),
    onSuccess: () => qc.invalidateQueries({ queryKey: dentalKeys.images(patientId) }),
  });
}

export function useImageAction(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { id: string; update: Parameters<typeof dentalService.updateImage>[1] } | { id: string; reason: string }) =>
      'reason' in a ? dentalService.imageEnteredInError(a.id, a.reason) : dentalService.updateImage(a.id, a.update),
    onSuccess: () => qc.invalidateQueries({ queryKey: dentalKeys.images(patientId) }),
  });
}

/**
 * An image file fetched with auth headers. `url` is a `data:` URL for previewable
 * images (the app's CSP allows `data:` images but not `blob:` ones); `blob` is the
 * file itself, for downloads.
 */
export function useImageFile(image: Pick<DentalImage, 'id' | 'url' | 'previewable'> | null, enabled = true) {
  const query = useQuery({
    queryKey: dentalKeys.imageBlob(image?.id ?? ''),
    queryFn: () => dentalService.imageBlob(image!),
    enabled: !!image && enabled,
    staleTime: Infinity,
    gcTime: 5 * 60_000,
  });
  const previewable = !!image?.previewable;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    if (!query.data || !previewable) return;
    let live = true;
    const reader = new FileReader();
    reader.onload = () => { if (live && typeof reader.result === 'string') setUrl(reader.result); };
    reader.readAsDataURL(query.data);
    return () => { live = false; reader.abort(); };
  }, [query.data, previewable]);
  return { url, blob: query.data ?? null, isLoading: query.isLoading, error: query.error };
}

// ─── Treatment plans ────────────────────────────────────────────────────────

export function usePlans(patientId: string, includeSuperseded = false) {
  return useQuery({
    queryKey: [...dentalKeys.plans(patientId), includeSuperseded],
    queryFn: () => dentalService.listPlans(patientId, { includeSuperseded }),
    enabled: !!patientId,
  });
}

export function usePlan(id: string | null) {
  return useQuery({ queryKey: dentalKeys.plan(id ?? ''), queryFn: () => dentalService.getPlan(id!), enabled: !!id });
}

export function usePendingPlans(enabled = true) {
  return useQuery({ queryKey: dentalKeys.pendingPlans(), queryFn: () => dentalService.pendingPlans(), enabled });
}

/** Puts a plan returned by a mutation into the cache and refreshes the lists. */
function usePlanSaved(patientId: string) {
  const qc = useQueryClient();
  return (plan: TreatmentPlanDetail) => {
    qc.setQueryData(dentalKeys.plan(plan.id), plan);
    void qc.invalidateQueries({ queryKey: dentalKeys.plans(patientId) });
    void qc.invalidateQueries({ queryKey: dentalKeys.pendingPlans() });
  };
}

export function useCreatePlan(patientId: string) {
  const saved = usePlanSaved(patientId);
  return useMutation({
    mutationFn: (body: { title: string; notes?: string; encounterId?: string; phases?: Array<{ name: string }> }) => dentalService.createPlan(patientId, body),
    onSuccess: saved,
  });
}

export function useUpdatePlan(patientId: string, planId: string) {
  const saved = usePlanSaved(patientId);
  return useMutation({
    mutationFn: (body: { title?: string; notes?: string | null; phases?: Array<{ name: string }> }) => dentalService.updatePlan(planId, body),
    onSuccess: saved,
  });
}

export function usePlanItemMutations(patientId: string, planId: string) {
  const saved = usePlanSaved(patientId);
  return {
    add: useMutation({ mutationFn: (item: NewPlanItem) => dentalService.addPlanItem(planId, item), onSuccess: saved }),
    update: useMutation({
      mutationFn: ({ itemId, item }: { itemId: string; item: Partial<NewPlanItem> }) => dentalService.updatePlanItem(itemId, item),
      onSuccess: saved,
    }),
    remove: useMutation({ mutationFn: (itemId: string) => dentalService.removePlanItem(itemId), onSuccess: saved }),
  };
}

export function usePlanAction(patientId: string, planId: string) {
  const saved = usePlanSaved(patientId);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ action, reason }: { action: 'estimate' | 'submit' | 'approve' | 'reject' | 'present' | 'revise' | 'cancel'; reason?: string }) =>
      dentalService.planAction(planId, action, reason),
    onSuccess: (plan) => {
      saved(plan);
      if (plan.id !== planId) void qc.invalidateQueries({ queryKey: dentalKeys.plan(planId) }); // revise: the old version changed too
    },
  });
}

export function usePlanDecisions(patientId: string, planId: string) {
  const saved = usePlanSaved(patientId);
  return useMutation({
    mutationFn: (decisions: Array<{ itemId: string; decision: PlanDecision }>) => dentalService.planDecisions(planId, decisions),
    onSuccess: saved,
  });
}

export function useOrderPlanItem(patientId: string) {
  const saved = usePlanSaved(patientId);
  const refresh = useClinicalInvalidate(patientId);
  return useMutation({
    mutationFn: ({ itemId, encounterId }: { itemId: string; encounterId: string }) => dentalService.orderPlanItem(itemId, { encounterId }),
    onSuccess: (res) => { saved(res.plan); refresh(); },
  });
}

// ─── Consent ────────────────────────────────────────────────────────────────

export function useConsentReference() {
  return useQuery({ queryKey: dentalKeys.consentReference(), queryFn: () => dentalService.getConsentReference(), staleTime: 60 * 60_000 });
}

export function useConsentTemplates(planId?: string, language?: string, enabled = true) {
  return useQuery({
    queryKey: dentalKeys.consentTemplates(planId, language),
    queryFn: () => dentalService.consentTemplates({ planId, language }),
    enabled,
  });
}

export function useConsents(patientId: string) {
  return useQuery({ queryKey: dentalKeys.consents(patientId), queryFn: () => dentalService.listConsents(patientId), enabled: !!patientId });
}

export function useConsent(id: string | null) {
  return useQuery({ queryKey: dentalKeys.consent(id ?? ''), queryFn: () => dentalService.getConsent(id!), enabled: !!id });
}

export function useCaptureConsent(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (form: FormData) => dentalService.captureConsent(patientId, form),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: dentalKeys.consents(patientId) });
      void qc.invalidateQueries({ queryKey: [...dentalKeys.all, 'consent-templates'] });
    },
  });
}

export function useRevokeConsent(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => dentalService.revokeConsent(id, reason),
    onSuccess: (c) => {
      qc.setQueryData(dentalKeys.consent(c.id), c);
      void qc.invalidateQueries({ queryKey: dentalKeys.consents(patientId) });
      void qc.invalidateQueries({ queryKey: [...dentalKeys.all, 'consent-templates'] });
    },
  });
}


/** A signature PNG (any `/api/v1/files` URL) fetched with auth headers, as a `data:` URL. */
export function useFileDataUrl(url: string | null) {
  const query = useQuery({
    queryKey: [...dentalKeys.all, 'file', url ?? ''],
    queryFn: () => dentalService.imageBlob({ url: url! }),
    enabled: !!url,
    staleTime: Infinity,
    gcTime: 5 * 60_000,
  });
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  useEffect(() => {
    setDataUrl(null);
    if (!query.data) return;
    let live = true;
    const reader = new FileReader();
    reader.onload = () => { if (live && typeof reader.result === 'string') setDataUrl(reader.result); };
    reader.readAsDataURL(query.data);
    return () => { live = false; reader.abort(); };
  }, [query.data]);
  return { url: dataUrl, isLoading: query.isLoading, error: query.error };
}

// ─── Billing ────────────────────────────────────────────────────────────────

export function useFinancialSummary(patientId: string, enabled = true) {
  return useQuery({ queryKey: dentalKeys.financial(patientId), queryFn: () => dentalService.financialSummary(patientId), enabled: enabled && !!patientId });
}

export function usePostProcedureCharge(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => dentalService.postProcedureCharge(id),
    onSettled: () => {
      // A failed post is recorded on the procedure too, so refresh either way.
      void qc.invalidateQueries({ queryKey: dentalKeys.procedures(patientId) });
      void qc.invalidateQueries({ queryKey: dentalKeys.financial(patientId) });
    },
  });
}

// ─── Prescriptions ──────────────────────────────────────────────────────────

export function useRxReference() {
  return useQuery({ queryKey: dentalKeys.rxReference(), queryFn: () => dentalService.rxReference(), staleTime: 60 * 60_000 });
}

export function useMedicationSearch(search: string) {
  const q = search.trim();
  return useQuery({ queryKey: dentalKeys.medications(q), queryFn: () => dentalService.searchMedications(q), enabled: q.length >= 2, staleTime: 5 * 60_000 });
}

/** The safety warnings for the drugs on the sheet, re-checked as lines change. */
export function useRxCheck(patientId: string, items: Array<Pick<RxLine, 'medicationId' | 'drugName' | 'genericName'>>) {
  const key = items.map((i) => ({ medicationId: i.medicationId ?? null, drugName: i.drugName.trim(), genericName: i.genericName ?? null }))
    .filter((i) => i.medicationId || i.drugName);
  return useQuery({
    queryKey: dentalKeys.rxCheck(patientId, key),
    queryFn: () => dentalService.checkRx(patientId, key),
    enabled: !!patientId && key.length > 0,
    placeholderData: (prev) => prev,
  });
}

export function useRxList(patientId: string, encounterId?: string) {
  return useQuery({
    queryKey: [...dentalKeys.rxList(patientId), encounterId ?? 'all'],
    queryFn: () => dentalService.listRx(patientId, { encounterId }),
    enabled: !!patientId,
  });
}

export function useRxIssue(id: string) {
  return useQuery({ queryKey: dentalKeys.rx(id), queryFn: () => dentalService.getRx(id), enabled: !!id });
}

export function useIssueRx(patientId: string, encounterId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (rx: NewRx) => dentalService.issueRx(encounterId, rx),
    onSuccess: (issue) => {
      qc.setQueryData(dentalKeys.rx(issue.id), issue);
      void qc.invalidateQueries({ queryKey: dentalKeys.rxList(patientId) });
    },
  });
}

// ─── Lab cases ──────────────────────────────────────────────────────────────

export function useLabReference() {
  return useQuery({ queryKey: dentalKeys.labReference(), queryFn: () => dentalService.labReference(), staleTime: 60 * 60_000 });
}

export function useLabVendors(includeInactive = false) {
  return useQuery({ queryKey: dentalKeys.labVendors(includeInactive), queryFn: () => dentalService.labVendors(includeInactive) });
}

export function useSaveLabVendor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, vendor }: { id?: string; vendor: Partial<LabVendor> }) => dentalService.saveLabVendor(id, vendor),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: [...dentalKeys.all, 'lab-vendors'] }); },
  });
}

export function useLabWorklist(q: LabWorklistQuery) {
  return useQuery({ queryKey: dentalKeys.labWorklist(q), queryFn: () => dentalService.labWorklist(q), placeholderData: (prev) => prev });
}

export function usePatientLabCases(patientId: string) {
  return useQuery({ queryKey: dentalKeys.labCases(patientId), queryFn: () => dentalService.patientLabCases(patientId), enabled: !!patientId });
}

export function useLabCase(id: string | null) {
  return useQuery({ queryKey: dentalKeys.labCase(id ?? ''), queryFn: () => dentalService.getLabCase(id!), enabled: !!id });
}

function useLabSaved() {
  const qc = useQueryClient();
  return (c: LabCase) => {
    void qc.invalidateQueries({ queryKey: [...dentalKeys.all, 'lab-cases'] });
    void qc.invalidateQueries({ queryKey: dentalKeys.labCase(c.id) });
    if (c.remakeOfId) void qc.invalidateQueries({ queryKey: dentalKeys.labCase(c.remakeOfId) });
    void qc.invalidateQueries({ queryKey: [...dentalKeys.all, 'lab-vendors'] });
    void qc.invalidateQueries({ queryKey: dentalKeys.financial(c.patientId) });
  };
}

export function useSaveLabCase(patientId: string) {
  const saved = useLabSaved();
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: LabCaseInput }) =>
      id ? dentalService.updateLabCase(id, body) : dentalService.createLabCase(patientId, body),
    onSuccess: saved,
  });
}

export function useLabAction() {
  const saved = useLabSaved();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action, body }: { id: string; action: Parameters<typeof dentalService.labAction>[1]; body?: Record<string, unknown> }) =>
      dentalService.labAction(id, action, body),
    onSuccess: saved,
    onError: () => { void qc.invalidateQueries({ queryKey: [...dentalKeys.all, 'lab-cases'] }); },
  });
}
