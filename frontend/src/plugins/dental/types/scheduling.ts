import type { BoardAction, DayPart, VisitType, WeeklyHours } from '../lib/rules/scheduling';
import type { RecallKind, RecallStatus, RecallUrgency } from '../lib/rules/recall';

export interface DentalChair {
  /** Foundation space id; what bookings, blocks and hours use. */
  chairId: string;
  configId: string;
  facilityId: string;
  name: string;
  code: string | null;
  color: string | null;
  sortOrder: number;
  defaultCleanupMinutes: number | null;
  capabilities: string[];
  active: boolean;
  hours: WeeklyHours[];
}

export interface ChairInput {
  name?: string;
  code?: string | null;
  color?: string | null;
  sortOrder?: number;
  defaultCleanupMinutes?: number | null;
  capabilities?: string[];
  active?: boolean;
  hours?: WeeklyHours[];
}

export interface SchedulingReference {
  /** Facility timezone (config locale.timezone). */
  timezone: string;
  visitTypes: VisitType[];
  capabilities: string[];
  waitlistStatuses: string[];
  dayParts: DayPart[];
  kinds: RecallKind[];
  statuses: RecallStatus[];
}

/** What a visit is for: catalogue codes with teeth, or plan items of the patient. */
export interface VisitProcedures {
  procedures?: Array<{ code: string; teeth?: number[] }>;
  procedureCodes?: string[];
  planItemIds?: string[];
  durationMinutes?: number;
}

export interface VisitQuote {
  prepMinutes: number;
  procedureMinutes: number;
  cleanupMinutes: number;
  totalMinutes: number;
  lines: Array<{ code: string; minutes: number }>;
  procedureCodes?: string[];
  planItemIds?: string[];
}

export interface SlotsQuery extends VisitProcedures {
  date: string;
  dentistId: string;
  chairId?: string;
  patientId?: string;
}

export interface SlotsResult {
  date: string;
  timezone: string;
  quote: VisitQuote;
  procedureCodes: string[];
  planItemIds: string[];
  chairs: Array<{ chairId: string; name: string; code: string | null; color: string | null; quote: VisitQuote; starts: string[] }>;
}

export interface BookVisit extends VisitProcedures {
  patientId: string;
  chairId: string;
  dentistId: string;
  assistantId?: string;
  assistantName?: string;
  startTime: string;
  visitType?: VisitType;
  notes?: string;
  holdId?: string;
  waitlistEntryId?: string;
  recallId?: string;
}

export interface AppointmentMeta {
  id: string;
  appointmentId: string;
  patientId: string;
  facilityId: string;
  chairSpaceId: string;
  dentistStaffId: string;
  dentistName: string | null;
  assistantStaffId: string | null;
  assistantName: string | null;
  visitType: VisitType;
  procedureCodes: string[];
  planItemIds: string[];
  prepMinutes: number;
  procedureMinutes: number;
  cleanupMinutes: number;
  startTime: string;
  endTime: string;
  emergency: boolean;
  holdId: string | null;
  waitlistEntryId: string | null;
  recallId: string | null;
  encounterId: string | null;
  notes: string | null;
}

export interface DentalVisit extends AppointmentMeta {
  status: string;
  linkedEncounterId?: string | null;
  chairName: string | null;
  preparationStart?: string;
  cleanupEnd?: string;
  actions: BoardAction[];
}

export interface BoardAppointment {
  id: string;
  patientId: string;
  patientName: string;
  mrn: string;
  ageYears: number | null;
  staffId: string | null;
  staffName: string | null;
  status: string;
  startTime: string;
  endTime: string;
  preparationStart: string | null;
  cleanupEnd: string | null;
  chairId: string;
  notes: string | null;
  linkedEncounterId: string | null;
  meta: AppointmentMeta | null;
  actions: BoardAction[];
}

export interface ChairBlock {
  id: string;
  chairId: string;
  blockType: string;
  startTime: string;
  endTime: string;
  reason: string | null;
  approvalStatus: string;
}

export interface EmergencyHold {
  id: string;
  facilityId: string;
  chairSpaceId: string;
  dentistStaffId: string | null;
  startTime: string;
  endTime: string;
  releaseAt: string;
  resourceBlockId: string | null;
  status: 'held' | 'used' | 'released' | 'cancelled';
  appointmentId: string | null;
  notes: string | null;
}

export interface BoardData {
  date: string;
  timezone: string;
  day: { start: string; end: string };
  chairs: Array<DentalChair & { open: Array<{ start: string; end: string }> }>;
  appointments: BoardAppointment[];
  blocks: ChairBlock[];
  holds: EmergencyHold[];
}

export interface WaitlistEntry {
  id: string;
  facilityId: string;
  patientId: string;
  patientName: string;
  mrn: string;
  dentistStaffId: string | null;
  procedureCodes: string[];
  durationMinutes: number | null;
  earliestDate: string | null;
  latestDate: string | null;
  dayParts: DayPart[];
  priority: 'routine' | 'soon' | 'urgent';
  status: 'waiting' | 'offered' | 'booked' | 'removed';
  statusReason: string | null;
  appointmentId: string | null;
  notes: string | null;
  createdAt: string;
}

export interface WaitlistInput {
  patientId?: string;
  dentistId?: string | null;
  procedureCodes?: string[];
  durationMinutes?: number | null;
  earliestDate?: string | null;
  latestDate?: string | null;
  dayParts?: DayPart[];
  priority?: 'routine' | 'soon' | 'urgent';
  notes?: string | null;
}

export interface Recall {
  id: string;
  patientId: string;
  patientName: string;
  mrn: string;
  patientPhone: string | null;
  kind: RecallKind;
  dueDate: string;
  status: RecallStatus;
  urgency: RecallUrgency;
  intervalMonths: number | null;
  sourceProcedureId: string | null;
  appointmentId: string | null;
  closedReason: string | null;
  notes: string | null;
  lastContactAt: string | null;
  contactCount: number;
}

export interface RecallContact {
  id: string;
  method: string;
  outcome: string;
  note: string | null;
  actorId: string | null;
  createdAt: string;
}

export interface RecallDetail extends Recall {
  contacts: RecallContact[];
}

export interface PageOf<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export interface PatientVisits {
  visits: DentalVisit[];
  recalls: Recall[];
  waitlist: WaitlistEntry[];
}
