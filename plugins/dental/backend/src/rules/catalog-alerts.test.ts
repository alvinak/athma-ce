import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateCatalogEntry } from './catalog';
import { ALERT_DEFINITIONS, compareAlerts, resolveAlertInput } from './medical-alerts';

test('catalogue entry: valid input is normalised', () => {
  const r = validateCatalogEntry({ code: 'd-2140', name: ' Amalgam, one surface ', category: 'restorative', toothScope: 'surface', baseMinutes: 30 });
  assert.equal(r.code, 'D-2140');
  assert.equal(r.name, 'Amalgam, one surface');
  assert.equal(r.requiresSurfaces, true);
  assert.deepEqual(r.durations, { prepMinutes: 0, baseMinutes: 30, perToothMinutes: 0, cleanupMinutes: 0 });
});

test('catalogue entry: bad input is rejected', () => {
  const ok = { code: 'D-0150', name: 'Exam', category: 'diagnostic', toothScope: 'mouth', baseMinutes: 20 };
  assert.throws(() => validateCatalogEntry({ ...ok, code: 'D0150' }), /D-1234/);
  assert.throws(() => validateCatalogEntry({ ...ok, name: '' }), /name/);
  assert.throws(() => validateCatalogEntry({ ...ok, category: 'magic' }), /category/);
  assert.throws(() => validateCatalogEntry({ ...ok, toothScope: 'nose' }), /toothScope/);
  assert.throws(() => validateCatalogEntry({ ...ok, baseMinutes: 0 }), /more than 0/);
  assert.throws(() => validateCatalogEntry({ ...ok, baseMinutes: 2.5 }), /whole number/);
  assert.throws(() => validateCatalogEntry({ ...ok, requiresSurfaces: true }), /requiresSurfaces/);
});

test('alert codes are unique', () => {
  assert.equal(new Set(ALERT_DEFINITIONS.map((d) => d.code)).size, ALERT_DEFINITIONS.length);
});

test('alert input: default severity, validation, other needs a note', () => {
  assert.deepEqual(resolveAlertInput({ code: 'anticoagulant' }), { code: 'anticoagulant', severity: 'critical', note: null });
  assert.equal(resolveAlertInput({ code: 'diabetes', severity: 'info', note: '  HbA1c 6.1 ' }).note, 'HbA1c 6.1');
  assert.throws(() => resolveAlertInput({ code: 'nope' }), /Unknown/);
  assert.throws(() => resolveAlertInput({ code: 'diabetes', severity: 'high' }), /Severity/);
  assert.throws(() => resolveAlertInput({ code: 'other' }), /note/);
});

test('alerts sort critical first', () => {
  const list = [
    { code: 'diabetes', severity: 'caution' as const },
    { code: 'other', severity: 'info' as const },
    { code: 'anticoagulant', severity: 'critical' as const },
  ].sort(compareAlerts);
  assert.deepEqual(list.map((a) => a.code), ['anticoagulant', 'diabetes', 'other']);
});
