import { clinicalClient } from '@/lib/api/client';
import type { WeeklyHours } from '../lib/rules/scheduling';
import type {
  BoardData, BookVisit, ChairBlock, ChairInput, DentalChair, DentalVisit, EmergencyHold, PageOf, PatientVisits, Recall, RecallDetail,
  SchedulingReference, SlotsQuery, SlotsResult, VisitProcedures, VisitQuote, WaitlistEntry, WaitlistInput,
} from '../types';

const BASE_URL = '/plugins/dental';

/** Chairs, booking, the chair board, holds, waitlist and recalls. The facility comes from the x-facility-id header. */
export const schedulingService = {
  async reference(): Promise<SchedulingReference> {
    const { data } = await clinicalClient.get(`${BASE_URL}/scheduling/reference`);
    return data.data;
  },

  async chairs(includeInactive = false): Promise<DentalChair[]> {
    const { data } = await clinicalClient.get(`${BASE_URL}/chairs`, { params: includeInactive ? { includeInactive: 'true' } : {} });
    return data.data;
  },

  async saveChair(chairId: string | undefined, body: ChairInput): Promise<DentalChair> {
    const { data } = chairId
      ? await clinicalClient.patch(`${BASE_URL}/chairs/${chairId}`, body)
      : await clinicalClient.post(`${BASE_URL}/chairs`, body);
    return data.data;
  },

  async setHours(chairId: string, hours: WeeklyHours[]): Promise<DentalChair> {
    const { data } = await clinicalClient.put(`${BASE_URL}/chairs/${chairId}/hours`, { hours });
    return data.data;
  },

  async createBlock(chairId: string, body: { startTime: string; endTime: string; reason?: string; blockType?: string }): Promise<ChairBlock> {
    const { data } = await clinicalClient.post(`${BASE_URL}/chairs/${chairId}/blocks`, body);
    return data.data;
  },

  async deleteBlock(chairId: string, blockId: string): Promise<void> {
    await clinicalClient.delete(`${BASE_URL}/chairs/${chairId}/blocks/${blockId}`);
  },

  async quote(body: VisitProcedures & { chairId?: string; patientId?: string }): Promise<VisitQuote> {
    const { data } = await clinicalClient.post(`${BASE_URL}/scheduling/quote`, body);
    return data.data;
  },

  async slots(body: SlotsQuery): Promise<SlotsResult> {
    const { data } = await clinicalClient.post(`${BASE_URL}/scheduling/slots`, body);
    return data.data;
  },

  async book(body: BookVisit): Promise<DentalVisit> {
    const { data } = await clinicalClient.post(`${BASE_URL}/appointments`, body);
    return data.data;
  },

  async visit(appointmentId: string): Promise<DentalVisit> {
    const { data } = await clinicalClient.get(`${BASE_URL}/appointments/${appointmentId}`);
    return data.data;
  },

  async reschedule(appointmentId: string, startTime: string, reason?: string): Promise<DentalVisit> {
    const { data } = await clinicalClient.post(`${BASE_URL}/appointments/${appointmentId}/reschedule`, { startTime, reason });
    return data.data;
  },

  async cancel(appointmentId: string, reason?: string): Promise<DentalVisit> {
    const { data } = await clinicalClient.post(`${BASE_URL}/appointments/${appointmentId}/cancel`, { reason });
    return data.data;
  },

  async setStatus(appointmentId: string, action: string, reason?: string): Promise<DentalVisit> {
    const { data } = await clinicalClient.post(`${BASE_URL}/appointments/${appointmentId}/status`, { action, reason });
    return data.data;
  },

  async board(date: string): Promise<BoardData> {
    const { data } = await clinicalClient.get(`${BASE_URL}/board`, { params: { date } });
    return data.data;
  },

  async holds(from?: string, to?: string): Promise<EmergencyHold[]> {
    const { data } = await clinicalClient.get(`${BASE_URL}/holds`, { params: { from, to } });
    return data.data;
  },

  async createHold(body: { chairId: string; dentistId?: string; startTime: string; endTime: string; notes?: string }): Promise<EmergencyHold> {
    const { data } = await clinicalClient.post(`${BASE_URL}/holds`, body);
    return data.data;
  },

  async releaseHold(id: string): Promise<EmergencyHold> {
    const { data } = await clinicalClient.post(`${BASE_URL}/holds/${id}/release`, {});
    return data.data;
  },

  async patientVisits(patientId: string): Promise<PatientVisits> {
    const { data } = await clinicalClient.get(`${BASE_URL}/patients/${patientId}/visits`);
    return data.data;
  },

  async waitlist(params: Record<string, string | number | undefined>): Promise<PageOf<WaitlistEntry>> {
    const { data } = await clinicalClient.get(`${BASE_URL}/waitlist`, { params });
    return data.data;
  },

  async saveWaitlist(id: string | undefined, body: WaitlistInput): Promise<WaitlistEntry> {
    const { data } = id
      ? await clinicalClient.patch(`${BASE_URL}/waitlist/${id}`, body)
      : await clinicalClient.post(`${BASE_URL}/waitlist`, body);
    return data.data;
  },

  async waitlistAction(id: string, action: 'offer' | 'remove', body: { note?: string; reason?: string }): Promise<WaitlistEntry> {
    const { data } = await clinicalClient.post(`${BASE_URL}/waitlist/${id}/${action}`, body);
    return data.data;
  },

  async recalls(params: Record<string, string | number | undefined>): Promise<PageOf<Recall> & { today: string }> {
    const { data } = await clinicalClient.get(`${BASE_URL}/recalls`, { params });
    return data.data;
  },

  async recall(id: string): Promise<RecallDetail> {
    const { data } = await clinicalClient.get(`${BASE_URL}/recalls/${id}`);
    return data.data;
  },

  async createRecall(patientId: string, body: { kind: string; dueDate: string; notes?: string }): Promise<RecallDetail> {
    const { data } = await clinicalClient.post(`${BASE_URL}/patients/${patientId}/recalls`, body);
    return data.data;
  },

  async updateRecall(id: string, body: { dueDate?: string; notes?: string | null }): Promise<RecallDetail> {
    const { data } = await clinicalClient.patch(`${BASE_URL}/recalls/${id}`, body);
    return data.data;
  },

  async cancelRecall(id: string, reason: string): Promise<RecallDetail> {
    const { data } = await clinicalClient.post(`${BASE_URL}/recalls/${id}/cancel`, { reason });
    return data.data;
  },

  async addRecallContact(id: string, body: { method: string; outcome: string; note?: string }): Promise<RecallDetail> {
    const { data } = await clinicalClient.post(`${BASE_URL}/recalls/${id}/contacts`, body);
    return data.data;
  },
};
