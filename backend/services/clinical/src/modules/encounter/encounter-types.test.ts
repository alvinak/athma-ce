import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ENCOUNTER_TYPE_CODE_PATTERN,
  isAllowedEncounterType,
} from './encounter-types';

test('built-in types are always allowed', () => {
  assert.ok(isAllowedEncounterType('outpatient', []));
  assert.ok(isAllowedEncounterType('inpatient', []));
});

test('plugin-registered types are allowed', () => {
  assert.ok(isAllowedEncounterType('dental_visit', ['dental_visit', 'oncology_consult']));
  assert.ok(isAllowedEncounterType('oncology_consult', ['dental_visit', 'oncology_consult']));
});

test('unknown types are rejected', () => {
  assert.equal(isAllowedEncounterType('bogus', ['dental_visit']), false);
  assert.equal(isAllowedEncounterType('dental_visit', []), false);
});

test('code pattern accepts snake_case and rejects labels', () => {
  assert.ok(ENCOUNTER_TYPE_CODE_PATTERN.test('dental_visit'));
  assert.ok(ENCOUNTER_TYPE_CODE_PATTERN.test('ot2'));
  assert.equal(ENCOUNTER_TYPE_CODE_PATTERN.test('Oncology Consultation'), false);
  assert.equal(ENCOUNTER_TYPE_CODE_PATTERN.test('1visit'), false);
  assert.equal(ENCOUNTER_TYPE_CODE_PATTERN.test('a'), false);
});
