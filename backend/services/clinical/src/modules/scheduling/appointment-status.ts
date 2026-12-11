/**
 * Appointment status lifecycle (pure rules, no Nest/Prisma imports).
 *
 *   scheduled ─┬─> confirmed ─┬─> checked_in ─┬─> in_progress ──> completed
 *              │              │               │
 *              ├──────────────┴─> no_show <───┘
 *              └─> checked_in
 *
 * Cancellation is not a transition here: it stays on the dedicated
 * POST /scheduling/appointments/:id/cancel endpoint, which also records the
 * cancellation reason and releases resources.
 */

export const APPOINTMENT_STATUSES = [
  'scheduled',
  'confirmed',
  'checked_in',
  'in_progress',
  'completed',
  'no_show',
  'cancelled',
] as const;

export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

/** Target statuses that PATCH /:id/status accepts. */
export const SETTABLE_APPOINTMENT_STATUSES = [
  'confirmed',
  'checked_in',
  'in_progress',
  'completed',
  'no_show',
] as const;

export type SettableAppointmentStatus = (typeof SETTABLE_APPOINTMENT_STATUSES)[number];

const TRANSITIONS: Record<string, readonly SettableAppointmentStatus[]> = {
  scheduled: ['confirmed', 'checked_in', 'no_show'],
  confirmed: ['checked_in', 'no_show'],
  checked_in: ['in_progress', 'no_show'],
  in_progress: ['completed'],
  completed: [],
  no_show: [],
  cancelled: [],
};

export function allowedNextStatuses(current: string): readonly SettableAppointmentStatus[] {
  return TRANSITIONS[current] ?? [];
}

export function canTransition(current: string, next: string): boolean {
  return (allowedNextStatuses(current) as readonly string[]).includes(next);
}

/**
 * Status that the appointment's resource allocations take on when the
 * appointment moves to `next`. `undefined` means leave resources unchanged.
 * Resource statuses: allocated, confirmed, in_use, completed, cancelled.
 */
export function resourceStatusFor(next: SettableAppointmentStatus): string | undefined {
  switch (next) {
    case 'confirmed':
      return 'confirmed';
    case 'in_progress':
      return 'in_use';
    case 'completed':
      return 'completed';
    case 'no_show':
      return 'cancelled';
    default:
      return undefined;
  }
}

/**
 * When an appointment completes, its cleanup buffer (e.g. chair
 * sterilisation) should run from the actual end time, keeping the same
 * length it was booked with. Returns the new end/cleanupEnd for a resource.
 */
export function shiftCleanupToActualEnd(
  resource: { startTime: Date; endTime: Date; cleanupEnd: Date | null },
  completedAt: Date,
): { endTime: Date; cleanupEnd: Date | null } {
  // Never end before the allocation started (e.g. a visit marked complete
  // ahead of its booked slot).
  const actualEnd =
    completedAt.getTime() < resource.startTime.getTime() ? resource.startTime : completedAt;
  if (!resource.cleanupEnd) {
    return { endTime: actualEnd, cleanupEnd: null };
  }
  const cleanupMs = Math.max(0, resource.cleanupEnd.getTime() - resource.endTime.getTime());
  return { endTime: actualEnd, cleanupEnd: new Date(actualEnd.getTime() + cleanupMs) };
}
