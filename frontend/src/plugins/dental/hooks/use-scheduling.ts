import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { schedulingService } from '../services/scheduling-service';
import type { WeeklyHours } from '../lib/rules/scheduling';
import type { BookVisit, ChairInput, SlotsQuery, WaitlistInput } from '../types';

const all = ['dental', 'scheduling'] as const;

export const schedulingKeys = {
  all,
  reference: () => [...all, 'reference'] as const,
  chairs: (includeInactive: boolean) => [...all, 'chairs', includeInactive] as const,
  board: (date: string) => [...all, 'board', date] as const,
  slots: (q: SlotsQuery | null) => [...all, 'slots', q] as const,
  holds: () => [...all, 'holds'] as const,
  visits: (patientId: string) => [...all, 'visits', patientId] as const,
  waitlist: (q: Record<string, unknown>) => [...all, 'waitlist', q] as const,
  recalls: (q: Record<string, unknown>) => [...all, 'recalls', q] as const,
  recall: (id: string) => [...all, 'recall', id] as const,
};

/** Every scheduling read is refetched after a booking change: board, slots, visits, lists. */
function useInvalidateScheduling() {
  const qc = useQueryClient();
  return () => { void qc.invalidateQueries({ queryKey: all }); };
}

export function useSchedulingReference() {
  return useQuery({ queryKey: schedulingKeys.reference(), queryFn: () => schedulingService.reference(), staleTime: 60 * 60_000 });
}

export function useChairs(includeInactive = false) {
  return useQuery({ queryKey: schedulingKeys.chairs(includeInactive), queryFn: () => schedulingService.chairs(includeInactive) });
}

export function useSaveChair() {
  const done = useInvalidateScheduling();
  return useMutation({
    mutationFn: ({ chairId, body }: { chairId?: string; body: ChairInput }) => schedulingService.saveChair(chairId, body),
    onSuccess: done,
  });
}

export function useSetChairHours() {
  const done = useInvalidateScheduling();
  return useMutation({
    mutationFn: ({ chairId, hours }: { chairId: string; hours: WeeklyHours[] }) => schedulingService.setHours(chairId, hours),
    onSuccess: done,
  });
}

export function useChairBlock() {
  const done = useInvalidateScheduling();
  return useMutation({
    mutationFn: async (v: { chairId: string; startTime: string; endTime: string; reason?: string } | { chairId: string; blockId: string }): Promise<void> => {
      if ('blockId' in v) await schedulingService.deleteBlock(v.chairId, v.blockId);
      else await schedulingService.createBlock(v.chairId, v);
    },
    onSuccess: done,
  });
}

/** The chair board for a facility day, refreshed every 30 seconds. */
export function useBoard(date: string) {
  return useQuery({
    queryKey: schedulingKeys.board(date),
    queryFn: () => schedulingService.board(date),
    refetchInterval: 30_000,
    placeholderData: (prev) => prev,
  });
}

export function useSlots(q: SlotsQuery | null) {
  return useQuery({ queryKey: schedulingKeys.slots(q), queryFn: () => schedulingService.slots(q!), enabled: !!q });
}

export function useBookVisit() {
  const done = useInvalidateScheduling();
  return useMutation({ mutationFn: (body: BookVisit) => schedulingService.book(body), onSuccess: done });
}

export function useVisitAction() {
  const done = useInvalidateScheduling();
  return useMutation({
    mutationFn: (v: { appointmentId: string; action: string; reason?: string; startTime?: string }) => {
      if (v.action === 'cancel') return schedulingService.cancel(v.appointmentId, v.reason);
      if (v.action === 'reschedule') return schedulingService.reschedule(v.appointmentId, v.startTime!, v.reason);
      return schedulingService.setStatus(v.appointmentId, v.action, v.reason);
    },
    onSuccess: done,
  });
}

export function useHolds() {
  return useQuery({ queryKey: schedulingKeys.holds(), queryFn: () => schedulingService.holds() });
}

export function useHoldMutation() {
  const done = useInvalidateScheduling();
  return useMutation({
    mutationFn: (v: { chairId: string; startTime: string; endTime: string; notes?: string } | { releaseId: string }) =>
      'releaseId' in v ? schedulingService.releaseHold(v.releaseId) : schedulingService.createHold(v),
    onSuccess: done,
  });
}

export function usePatientVisits(patientId: string) {
  return useQuery({ queryKey: schedulingKeys.visits(patientId), queryFn: () => schedulingService.patientVisits(patientId), enabled: !!patientId });
}

export function useWaitlist(q: Record<string, string | number | undefined>) {
  return useQuery({ queryKey: schedulingKeys.waitlist(q), queryFn: () => schedulingService.waitlist(q), placeholderData: (prev) => prev });
}

export function useSaveWaitlist() {
  const done = useInvalidateScheduling();
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: WaitlistInput }) => schedulingService.saveWaitlist(id, body),
    onSuccess: done,
  });
}

export function useWaitlistAction() {
  const done = useInvalidateScheduling();
  return useMutation({
    mutationFn: (v: { id: string; action: 'offer' | 'remove'; note?: string; reason?: string }) =>
      schedulingService.waitlistAction(v.id, v.action, { note: v.note, reason: v.reason }),
    onSuccess: done,
  });
}

export function useRecalls(q: Record<string, string | number | undefined>) {
  return useQuery({ queryKey: schedulingKeys.recalls(q), queryFn: () => schedulingService.recalls(q), placeholderData: (prev) => prev });
}

export function useRecall(id: string | null) {
  return useQuery({ queryKey: schedulingKeys.recall(id ?? ''), queryFn: () => schedulingService.recall(id!), enabled: !!id });
}

export function useRecallMutation() {
  const done = useInvalidateScheduling();
  return useMutation({
    mutationFn: (v:
      | { kind: 'create'; patientId: string; body: { kind: string; dueDate: string; notes?: string } }
      | { kind: 'update'; id: string; body: { dueDate?: string; notes?: string | null } }
      | { kind: 'cancel'; id: string; reason: string }
      | { kind: 'contact'; id: string; body: { method: string; outcome: string; note?: string } }) => {
      switch (v.kind) {
        case 'create': return schedulingService.createRecall(v.patientId, v.body);
        case 'update': return schedulingService.updateRecall(v.id, v.body);
        case 'cancel': return schedulingService.cancelRecall(v.id, v.reason);
        default: return schedulingService.addRecallContact(v.id, v.body);
      }
    },
    onSuccess: done,
  });
}
