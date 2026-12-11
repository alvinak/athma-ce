import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SchedulingRuleError, dayPart, findStarts, holdReleaseAt, intersect, merge, overlaps, quoteDuration, roundUp, subtract, validateWaitlist,
  validateHours, validateChair, boardActions, ACTION_STATUS,
} from './scheduling';
import { RecallRuleError, addMonths, recallFor, recallUrgency, validateContact, validateRecall } from './recall';

const M = 60_000;
const at = (hhmm: string) => Date.parse(`2026-12-14T${hhmm}:00Z`);
const iv = (a: string, b: string) => ({ start: at(a), end: at(b) });

// ─── Duration ───────────────────────────────────────────────────────────────

test('a visit shares set-up and cleanup and adds procedure times', () => {
  const q = quoteDuration([
    { code: 'D-2392', prepMinutes: 5, baseMinutes: 20, perToothMinutes: 10, cleanupMinutes: 10, teeth: 2 },
    { code: 'D-1110', prepMinutes: 5, baseMinutes: 40, perToothMinutes: 0, cleanupMinutes: 5, teeth: 0 },
  ], { defaultCleanupMinutes: 10 });
  assert.deepEqual([q.prepMinutes, q.procedureMinutes, q.cleanupMinutes, q.totalMinutes], [5, 80, 10, 95]);
  assert.deepEqual(q.lines, [{ code: 'D-2392', minutes: 40 }, { code: 'D-1110', minutes: 40 }]);
});

test('per-tooth work counts at least one tooth; times round up to 5 minutes', () => {
  const q = quoteDuration([{ code: 'D-1351', prepMinutes: 2, baseMinutes: 0, perToothMinutes: 7, cleanupMinutes: 0, teeth: 0 }], { defaultCleanupMinutes: 12 });
  assert.deepEqual([q.prepMinutes, q.procedureMinutes, q.cleanupMinutes], [5, 10, 15]);
  assert.equal(roundUp(31), 35);
});

test('a visit with no procedures uses the fallback length and the default cleanup', () => {
  const q = quoteDuration([], { defaultCleanupMinutes: 10, fallbackMinutes: 30 });
  assert.deepEqual([q.prepMinutes, q.procedureMinutes, q.cleanupMinutes, q.totalMinutes], [0, 30, 10, 40]);
});

// ─── Intervals and slots ────────────────────────────────────────────────────

test('merge, intersect and subtract', () => {
  assert.deepEqual(merge([iv('10:00', '11:00'), iv('09:00', '10:00'), iv('12:00', '12:30')]), [iv('09:00', '11:00'), iv('12:00', '12:30')]);
  assert.deepEqual(intersect([iv('09:00', '12:00')], [iv('08:00', '10:00'), iv('11:00', '13:00')]), [iv('09:00', '10:00'), iv('11:00', '12:00')]);
  assert.deepEqual(subtract([iv('09:00', '12:00')], [iv('10:00', '10:30'), iv('11:45', '13:00')]), [iv('09:00', '10:00'), iv('10:30', '11:45')]);
  assert.ok(overlaps(iv('09:00', '10:00'), iv('09:59', '11:00')));
  assert.ok(!overlaps(iv('09:00', '10:00'), iv('10:00', '11:00')));
});

test('a start needs the chair for prep + procedure + cleanup and the dentist for the procedure', () => {
  const quote = { prepMinutes: 10, procedureMinutes: 30, cleanupMinutes: 10 };
  const starts = findStarts({
    chairFree: [iv('09:00', '10:15')],
    dentistFree: [iv('09:00', '09:45'), iv('09:50', '11:00')],
    quote,
  });
  // chair: start ≥ 09:10, start + 40 ≤ 10:15 → ≤ 09:35; dentist: start..start+30 inside a free block
  assert.deepEqual(starts.map((t) => new Date(t).toISOString().slice(11, 16)), ['09:10', '09:15']);
  const later = findStarts({ chairFree: [iv('09:00', '12:00')], dentistFree: [iv('09:00', '12:00')], quote, notBefore: at('11:00'), limit: 2 });
  assert.deepEqual(later.map((t) => new Date(t).toISOString().slice(11, 16)), ['11:00', '11:05']);
});

test('emergency holds release a set time before they start; day parts', () => {
  assert.equal(holdReleaseAt(at('14:00'), 60), at('13:00'));
  assert.equal(holdReleaseAt(at('14:00'), -5), at('14:00'));
  assert.deepEqual([dayPart(8), dayPart(12), dayPart(16), dayPart(17)], ['morning', 'afternoon', 'afternoon', 'evening']);
  assert.equal(at('09:05') - at('09:00'), 5 * M);
});

test('waitlist entries are checked', () => {
  const w = validateWaitlist({ procedureCodes: ['D-1110', 'D-1110'], durationMinutes: 45, earliestDate: '2026-12-15', dayParts: ['morning'], priority: 'soon' });
  assert.deepEqual([w.procedureCodes, w.durationMinutes, w.priority, w.latestDate], [['D-1110'], 45, 'soon', null]);
  assert.throws(() => validateWaitlist({ durationMinutes: 2 }), SchedulingRuleError);
  assert.throws(() => validateWaitlist({ earliestDate: '2026-12-20', latestDate: '2026-12-10' }), /before/);
  assert.throws(() => validateWaitlist({ dayParts: ['night'] }), SchedulingRuleError);
  assert.throws(() => validateWaitlist({ priority: 'asap' }), SchedulingRuleError);
});

// ─── Recalls ────────────────────────────────────────────────────────────────

test('recall due dates add months and clamp to the end of the month', () => {
  assert.equal(addMonths('2026-06-15', 6), '2026-12-15');
  assert.equal(addMonths('2026-08-31', 6), '2027-02-28');
  assert.equal(addMonths('2027-11-30', 3), '2028-02-29');
  assert.throws(() => addMonths('2026-13-01', 6), RecallRuleError);
  assert.throws(() => addMonths('2026-01-01', 0), RecallRuleError);
});

test('completed procedures set the right recall; perio maintenance wins over hygiene', () => {
  assert.deepEqual(recallFor(['D-1110'], 6), { kind: 'hygiene', months: 6 });
  assert.deepEqual(recallFor(['D-1110', 'D-4910'], 6), { kind: 'perio_maintenance', months: 3 });
  assert.deepEqual(recallFor(['D-0150', 'D-2392'], 9), { kind: 'exam', months: 9 });
  assert.equal(recallFor(['D-2392'], 6), null);
});

test('recall urgency', () => {
  assert.equal(recallUrgency('due', '2026-12-01', '2026-12-11'), 'overdue');
  assert.equal(recallUrgency('due', '2027-01-05', '2026-12-11'), 'due_soon');
  assert.equal(recallUrgency('due', '2027-03-01', '2026-12-11'), 'later');
  assert.equal(recallUrgency('booked', '2026-12-01', '2026-12-11'), 'closed');
});

test('hand-made recalls and contact attempts are checked', () => {
  assert.deepEqual(validateRecall({ kind: 'implant_review', dueDate: '2027-06-01', notes: ' 1 year ' }), { kind: 'implant_review', dueDate: '2027-06-01', notes: '1 year' });
  assert.throws(() => validateRecall({ kind: 'yearly', dueDate: '2027-06-01' }), RecallRuleError);
  assert.throws(() => validateRecall({ kind: 'exam', dueDate: '06/01/2027' }), RecallRuleError);
  assert.deepEqual(validateContact({ method: 'phone', outcome: 'no_answer' }), { method: 'phone', outcome: 'no_answer', note: null });
  assert.throws(() => validateContact({ method: 'pigeon', outcome: 'booked' }), RecallRuleError);
});

test('facility time: local days and wall-clock parts', async () => {
  const { zonedDay, zonedParts, zonedTime } = await import('./scheduling');
  assert.deepEqual(zonedDay('2026-12-14', 'UTC'), { start: Date.parse('2026-12-14T00:00:00Z'), end: Date.parse('2026-12-15T00:00:00Z') });
  assert.equal(zonedTime('2026-12-14', '09:00', 'Asia/Kolkata'), Date.parse('2026-12-14T03:30:00Z'));
  assert.equal(zonedTime('2026-12-14', '09:00', 'Asia/Dubai'), Date.parse('2026-12-14T05:00:00Z'));
  assert.deepEqual(zonedParts(Date.parse('2026-12-14T20:00:00Z'), 'Asia/Kolkata'), { date: '2026-12-15', hour: 1, minute: 30, weekday: 2 });
  // DST: 2026-03-08 is 23 hours long in New York
  const day = zonedDay('2026-03-08', 'America/New_York');
  assert.equal((day.end - day.start) / 3_600_000, 23);
  assert.equal(zonedParts(0, 'Not/AZone').date, '1970-01-01');
});

test('weekly hours: sorted, checked and no overlaps', () => {
  const h = validateHours([{ dayOfWeek: 2, startTime: '14:00', endTime: '18:00' }, { dayOfWeek: 2, startTime: '08:30:00', endTime: '12:00' }]);
  assert.deepEqual(h.map((x) => x.startTime), ['08:30', '14:00']);
  assert.throws(() => validateHours([{ dayOfWeek: 7, startTime: '08:00', endTime: '09:00' }]), SchedulingRuleError);
  assert.throws(() => validateHours([{ dayOfWeek: 1, startTime: '10:00', endTime: '09:00' }]), SchedulingRuleError);
  assert.throws(() => validateHours([{ dayOfWeek: 1, startTime: '08:00', endTime: '12:00' }, { dayOfWeek: 1, startTime: '11:00', endTime: '13:00' }]), SchedulingRuleError);
  assert.throws(() => validateHours({}), SchedulingRuleError);
  assert.deepEqual(validateHours([]), []);
});

test('chair fields and board actions', () => {
  assert.equal(validateChair({ name: ' Chair 5 ', capabilities: ['surgery', 'surgery'] }, false).name, 'Chair 5');
  assert.deepEqual(validateChair({ capabilities: ['surgery', 'surgery'], name: 'x' }, false).capabilities, ['surgery']);
  assert.throws(() => validateChair({}, false), SchedulingRuleError);
  assert.throws(() => validateChair({ name: 'x', capabilities: ['laser'] }, false), SchedulingRuleError);
  assert.throws(() => validateChair({ color: 'url(x)' }, true), SchedulingRuleError);
  assert.deepEqual(validateChair({ active: false }, true), { active: false });
  assert.deepEqual(boardActions('checked_in'), ['start', 'no_show']);
  assert.deepEqual(boardActions('completed'), []);
  assert.equal(ACTION_STATUS.start, 'in_progress');
});
