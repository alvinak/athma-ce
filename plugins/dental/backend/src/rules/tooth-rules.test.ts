import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_TEETH, PERMANENT_TEETH, PRIMARY_TEETH, assertFdi, fdiToPalmer, fdiToUniversal, formatTooth, isAnterior,
  isMaxillary, palmerToFdi, parseTooth, quadrantOf, toothKind, universalToFdi,
} from './tooth-numbering';
import { buildDentition, defaultDentitionForAge, predecessorOf, successorOf } from './dentition';
import { normalizeSurfaces, validSurfaces } from './surfaces';

test('there are 52 teeth: 32 permanent and 20 primary', () => {
  assert.equal(PERMANENT_TEETH.length, 32);
  assert.equal(PRIMARY_TEETH.length, 20);
  assert.equal(new Set(ALL_TEETH).size, 52);
});

test('Universal round-trips for all 52 teeth and is a bijection', () => {
  const seen = new Set<string>();
  for (const fdi of ALL_TEETH) {
    const u = fdiToUniversal(fdi);
    assert.equal(universalToFdi(u), fdi, `round trip ${fdi} via ${u}`);
    seen.add(u);
  }
  assert.equal(seen.size, 52);
});

test('Universal anchor points', () => {
  assert.equal(fdiToUniversal(18), '1');
  assert.equal(fdiToUniversal(11), '8');
  assert.equal(fdiToUniversal(21), '9');
  assert.equal(fdiToUniversal(28), '16');
  assert.equal(fdiToUniversal(38), '17');
  assert.equal(fdiToUniversal(36), '19');
  assert.equal(fdiToUniversal(48), '32');
  assert.equal(fdiToUniversal(55), 'A');
  assert.equal(fdiToUniversal(51), 'E');
  assert.equal(fdiToUniversal(61), 'F');
  assert.equal(fdiToUniversal(65), 'J');
  assert.equal(fdiToUniversal(75), 'K');
  assert.equal(fdiToUniversal(71), 'O');
  assert.equal(fdiToUniversal(81), 'P');
  assert.equal(fdiToUniversal(85), 'T');
  assert.equal(universalToFdi('t'), 85);
});

test('Palmer round-trips for all 52 teeth', () => {
  for (const fdi of ALL_TEETH) assert.equal(palmerToFdi(fdiToPalmer(fdi)), fdi);
  assert.equal(fdiToPalmer(36), 'LL6');
  assert.equal(fdiToPalmer(51), 'URA');
  assert.equal(fdiToPalmer(85), 'LRE');
});

test('invalid tooth numbers are rejected', () => {
  for (const bad of [0, 10, 19, 29, 56, 66, 90, 9, 100]) assert.throws(() => assertFdi(bad));
  assert.throws(() => universalToFdi('33'));
  assert.throws(() => universalToFdi('U'));
  assert.throws(() => palmerToFdi('UR9'));
  assert.throws(() => palmerToFdi('URF'));
  assert.equal(assertFdi('36'), 36);
});

test('format and parse honour the numbering system', () => {
  assert.equal(formatTooth(36, 'UNIVERSAL'), '19');
  assert.equal(parseTooth('19', 'UNIVERSAL'), 36);
  assert.equal(parseTooth('LL6', 'PALMER'), 36);
  assert.equal(formatTooth(36, 'FDI'), '36');
});

test('tooth kind, arch and quadrant', () => {
  assert.equal(toothKind(11), 'incisor');
  assert.equal(toothKind(13), 'canine');
  assert.equal(toothKind(14), 'premolar');
  assert.equal(toothKind(36), 'molar');
  assert.equal(toothKind(54), 'molar');
  assert.equal(quadrantOf(36), 'LL');
  assert.equal(quadrantOf(55), 'UR');
  assert.equal(isMaxillary(26), true);
  assert.equal(isMaxillary(46), false);
  assert.equal(isAnterior(53), true);
  assert.equal(isAnterior(14), false);
});

test('succession maps primary teeth to their successors and back', () => {
  for (const p of PRIMARY_TEETH) assert.equal(predecessorOf(successorOf(p)), p);
  assert.equal(successorOf(55), 15);
  assert.equal(successorOf(84), 44);
  assert.equal(predecessorOf(16), null);
  assert.throws(() => successorOf(11));
  assert.throws(() => predecessorOf(51));
});

test('dentition layouts', () => {
  assert.deepEqual(buildDentition('permanent')[0], [11, 12, 13, 14, 15, 16, 17, 18]);
  assert.deepEqual(buildDentition('primary')[2], [71, 72, 73, 74, 75]);
  const mixed = buildDentition('mixed', [11, 21, 31, 41]);
  assert.deepEqual(mixed[0], [11, 52, 53, 54, 55, 16, 17, 18]);
  assert.deepEqual(mixed[3], [41, 82, 83, 84, 85, 46, 47, 48]);
  assert.equal(defaultDentitionForAge(4), 'primary');
  assert.equal(defaultDentitionForAge(8), 'mixed');
  assert.equal(defaultDentitionForAge(30), 'permanent');
  assert.equal(defaultDentitionForAge(null), 'permanent');
});

test('valid surfaces depend on tooth type and arch', () => {
  assert.deepEqual(validSurfaces(36), ['M', 'O', 'D', 'B', 'L']);
  assert.deepEqual(validSurfaces(16), ['M', 'O', 'D', 'B', 'P']);
  assert.deepEqual(validSurfaces(11), ['M', 'I', 'D', 'B', 'P']);
  assert.deepEqual(validSurfaces(83), ['M', 'I', 'D', 'B', 'L']);
});

test('surface normalisation', () => {
  assert.equal(normalizeSurfaces(36, 'dom'), 'MOD');
  assert.equal(normalizeSurfaces(36, ['b', 'O', 'o']), 'OB');
  assert.equal(normalizeSurfaces(16, 'MOL'), 'MOP'); // L on an upper tooth means palatal
  assert.equal(normalizeSurfaces(11, 'F'), 'B');
  assert.equal(normalizeSurfaces(36, ''), '');
  assert.throws(() => normalizeSurfaces(36, 'I'), /not valid/);
  assert.throws(() => normalizeSurfaces(11, 'O'), /not valid/);
  assert.throws(() => normalizeSurfaces(46, 'P'), /not valid/);
  assert.throws(() => normalizeSurfaces(36, 'X'), /not valid/);
});
