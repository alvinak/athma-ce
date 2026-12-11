import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allowedNextStatuses,
  canTransition,
  resourceStatusFor,
  shiftCleanupToActualEnd,
} from './appointment-status';

test('scheduled can be confirmed, checked in or marked no-show', () => {
  assert.deepEqual([...allowedNextStatuses('scheduled')], ['confirmed', 'checked_in', 'no_show']);
});

test('happy path scheduled -> confirmed -> checked_in -> in_progress -> completed', () => {
  assert.ok(canTransition('scheduled', 'confirmed'));
  assert.ok(canTransition('confirmed', 'checked_in'));
  assert.ok(canTransition('checked_in', 'in_progress'));
  assert.ok(canTransition('in_progress', 'completed'));
});

test('cannot skip straight to completed or go backwards', () => {
  assert.equal(canTransition('scheduled', 'completed'), false);
  assert.equal(canTransition('checked_in', 'confirmed'), false);
  assert.equal(canTransition('in_progress', 'checked_in'), false);
  assert.equal(canTransition('in_progress', 'no_show'), false);
});

test('terminal statuses allow nothing', () => {
  for (const s of ['completed', 'no_show', 'cancelled']) {
    assert.equal(allowedNextStatuses(s).length, 0, s);
  }
});

test('unknown current status allows nothing', () => {
  assert.equal(canTransition('bogus', 'checked_in'), false);
});

test('resource statuses follow the appointment', () => {
  assert.equal(resourceStatusFor('in_progress'), 'in_use');
  assert.equal(resourceStatusFor('completed'), 'completed');
  assert.equal(resourceStatusFor('no_show'), 'cancelled');
  assert.equal(resourceStatusFor('confirmed'), 'confirmed');
  assert.equal(resourceStatusFor('checked_in'), undefined);
});

test('completing before the booked start never ends before the start', () => {
  const shifted = shiftCleanupToActualEnd(
    {
      startTime: new Date('2026-12-14T10:00:00Z'),
      endTime: new Date('2026-12-14T10:30:00Z'),
      cleanupEnd: new Date('2026-12-14T10:45:00Z'),
    },
    new Date('2026-12-11T03:36:00Z'),
  );
  assert.equal(shifted.endTime.toISOString(), '2026-12-14T10:00:00.000Z');
  assert.equal(shifted.cleanupEnd!.toISOString(), '2026-12-14T10:15:00.000Z');
});

test('cleanup buffer keeps its length and starts at the actual end', () => {
  const booked = {
    startTime: new Date('2026-12-11T10:00:00Z'),
    endTime: new Date('2026-12-11T10:30:00Z'),
    cleanupEnd: new Date('2026-12-11T10:45:00Z'), // 15 min sterilisation
  };
  const actualEnd = new Date('2026-12-11T10:20:00Z'); // finished early
  const shifted = shiftCleanupToActualEnd(booked, actualEnd);
  assert.equal(shifted.endTime.toISOString(), '2026-12-11T10:20:00.000Z');
  assert.equal(shifted.cleanupEnd!.toISOString(), '2026-12-11T10:35:00.000Z');
});

test('no cleanup buffer stays null', () => {
  const shifted = shiftCleanupToActualEnd(
    {
      startTime: new Date('2026-12-11T10:00:00Z'),
      endTime: new Date('2026-12-11T10:30:00Z'),
      cleanupEnd: null,
    },
    new Date('2026-12-11T10:40:00Z'),
  );
  assert.equal(shifted.cleanupEnd, null);
  assert.equal(shifted.endTime.toISOString(), '2026-12-11T10:40:00.000Z');
});
