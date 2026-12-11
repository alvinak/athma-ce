import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHART_CODES, validateBridge, diffChart, foldChart, isActiveAt, toothItems, validateChartEntry, type ChartEntryLike } from './tooth-state';
import { resolveDentition, successorOf } from './dentition';
import { PERMANENT_TEETH, PRIMARY_TEETH } from './tooth-numbering';
import {
  cal, comparePerio, furcationEntrances, probingSequence, summarizePerio, validateSite, validateToothRecord,
  type SiteRecord,
} from './perio';

const e = (id: string, tooth: number, code: string, surfaces = '', recordedAt = '2026-01-01', extra: Partial<ChartEntryLike> = {}): ChartEntryLike =>
  ({ id, tooth, code, surfaces, status: 'present', recordedAt, resolvedAt: null, ...extra });

test('chart codes are unique', () => {
  assert.equal(new Set(CHART_CODES.map((c) => c.code)).size, CHART_CODES.length);
});

test('validateChartEntry normalises surfaces and enforces the surface rule', () => {
  assert.deepEqual(validateChartEntry({ tooth: 36, code: 'caries', surfaces: 'dom' }), { tooth: 36, code: 'caries', surfaces: 'MOD' });
  assert.deepEqual(validateChartEntry({ tooth: '16', code: 'crown' }), { tooth: 16, code: 'crown', surfaces: '' });
  assert.throws(() => validateChartEntry({ tooth: 36, code: 'caries' }), /needs at least one surface/);
  assert.throws(() => validateChartEntry({ tooth: 36, code: 'crown', surfaces: 'O' }), /whole tooth/);
  assert.throws(() => validateChartEntry({ tooth: 36, code: 'caries', surfaces: 'I' }), /not valid/);
  assert.throws(() => validateChartEntry({ tooth: 99, code: 'caries', surfaces: 'O' }), /Invalid FDI/);
  assert.throws(() => validateChartEntry({ tooth: 36, code: 'magic' }), /Unknown chart code/);
});

test('isActiveAt respects recorded, resolved and entered-in-error', () => {
  const x = e('a', 36, 'caries', 'O', '2026-01-10', { resolvedAt: '2026-03-01' });
  assert.equal(isActiveAt(x, '2026-01-09'), false);
  assert.equal(isActiveAt(x, '2026-02-01'), true);
  assert.equal(isActiveAt(x, '2026-03-01'), false);
  assert.equal(isActiveAt({ ...x, status: 'entered_in_error', resolvedAt: null }, '2026-02-01'), false);
});

test('foldChart builds per-tooth state', () => {
  const chart = foldChart([
    e('1', 36, 'caries', 'OD'),
    e('2', 36, 'restoration_composite', 'M'),
    e('3', 36, 'root_canal'),
    e('4', 46, 'extracted'),
    e('5', 46, 'implant', '', '2026-02-01'),
    e('6', 11, 'crown', '', '2026-01-01', { status: 'entered_in_error' }),
  ], '2026-06-01');
  const t36 = chart.get(36)!;
  assert.equal(t36.presence, 'present');
  assert.deepEqual(t36.codes, ['root_canal']);
  assert.deepEqual(t36.surfaces, { O: ['caries'], D: ['caries'], M: ['restoration_composite'] });
  assert.equal(chart.get(46)!.presence, 'implant');
  assert.equal(chart.has(11), false);
  assert.deepEqual(toothItems(t36), ['caries:OD', 'restoration_composite:M', 'root_canal']);
  assert.equal(foldChart([e('4', 46, 'extracted')]).get(46)!.presence, 'missing');
});

test('diffChart reports added and removed items per tooth', () => {
  const entries = [
    e('1', 36, 'caries', 'O', '2026-01-01', { status: 'resolved', resolvedAt: '2026-02-01' }),
    e('2', 36, 'restoration_composite', 'O', '2026-02-01'),
    e('3', 21, 'crown'),
  ];
  const changes = diffChart(foldChart(entries, '2026-01-15'), foldChart(entries, '2026-03-01'));
  assert.deepEqual(changes, [{ tooth: 36, added: ['restoration_composite:O'], removed: ['caries:O'] }]);
});

test('resolveDentition uses age and eruption records', () => {
  assert.deepEqual(resolveDentition(4, []), { kind: 'primary', eruptedPermanent: [] });
  assert.deepEqual(resolveDentition(5, [{ tooth: 36, status: 'erupted' }]), { kind: 'mixed', eruptedPermanent: [36] });
  assert.equal(resolveDentition(9, []).kind, 'mixed');
  const allErupted = PRIMARY_TEETH.map((p) => ({ tooth: successorOf(p), status: 'erupted' as const }));
  assert.equal(resolveDentition(11, allErupted).kind, 'permanent');
  const retained = resolveDentition(30, [{ tooth: 75, status: 'erupted' }]);
  assert.equal(retained.kind, 'mixed');
  assert.equal(retained.eruptedPermanent.includes(35), false);
  assert.equal(retained.eruptedPermanent.length, PERMANENT_TEETH.length - 1);
  assert.deepEqual(resolveDentition(30, []), { kind: 'permanent', eruptedPermanent: [] });
});

test('perio site validation and CAL', () => {
  const s = validateSite({ tooth: 16, site: 'MB', probingDepth: 5, gingivalMargin: 2, bleeding: true });
  assert.equal(s.cal, 7);
  assert.equal(validateSite({ tooth: 16, site: 'B', probingDepth: 3, gingivalMargin: -2 }).cal, 1);
  assert.equal(validateSite({ tooth: 16, site: 'B', probingDepth: 3 }).cal, null);
  assert.equal(cal(null, 1), null);
  assert.throws(() => validateSite({ tooth: 16, site: 'X', probingDepth: 3 }), /site/);
  assert.throws(() => validateSite({ tooth: 16, site: 'B', probingDepth: 16 }), /probingDepth/);
  assert.throws(() => validateSite({ tooth: 16, site: 'B', probingDepth: 2.5 }), /probingDepth/);
  assert.throws(() => validateSite({ tooth: 55, site: 'B', probingDepth: 2 }), /primary tooth/);
});

test('furcation entrances and tooth record validation', () => {
  assert.deepEqual(furcationEntrances(16), ['B', 'MP', 'DP']);
  assert.deepEqual(furcationEntrances(36), ['B', 'L']);
  assert.deepEqual(furcationEntrances(14), ['MP', 'DP']);
  assert.deepEqual(furcationEntrances(44), []);
  assert.deepEqual(validateToothRecord({ tooth: 36, mobility: 1, furcation: { B: 2, L: 0 } }), { tooth: 36, missing: false, mobility: 1, furcation: { B: 2 } });
  assert.throws(() => validateToothRecord({ tooth: 36, furcation: { MP: 1 } }), /no furcation entrance/);
  assert.throws(() => validateToothRecord({ tooth: 36, mobility: 4 }), /mobility/);
});

test('probing sequence follows the usual path and skips missing teeth', () => {
  const seq = probingSequence(PERMANENT_TEETH);
  assert.equal(seq.length, 32 * 6);
  assert.deepEqual(seq.slice(0, 4), [{ tooth: 18, site: 'DB' }, { tooth: 18, site: 'B' }, { tooth: 18, site: 'MB' }, { tooth: 17, site: 'DB' }]);
  assert.deepEqual(seq[24], { tooth: 21, site: 'MB' });
  assert.deepEqual(seq[48], { tooth: 28, site: 'DL' });
  assert.deepEqual(seq[seq.length - 1], { tooth: 38, site: 'DB' });
  assert.equal(new Set(seq.map((s) => `${s.tooth}${s.site}`)).size, seq.length);
  assert.equal(probingSequence(PERMANENT_TEETH.filter((t) => t !== 18)).some((s) => s.tooth === 18), false);
});

const site = (tooth: number, s: string, pd: number | null, gm: number | null, bleeding = false, plaque = false): SiteRecord =>
  ({ tooth, site: s as SiteRecord['site'], probingDepth: pd, gingivalMargin: gm, bleeding, suppuration: false, plaque, cal: cal(pd, gm) });

test('perio summary', () => {
  const sites = [site(16, 'MB', 6, 1, true, true), site(16, 'B', 3, 0), site(16, 'DB', 4, 0, true), site(17, 'B', 2, 0), site(18, 'B', 9, 0, true)];
  const sum = summarizePerio(sites, [{ tooth: 16, missing: false, mobility: 1, furcation: { B: 1 } }, { tooth: 18, missing: true, mobility: null, furcation: {} }], 5);
  assert.equal(sum.sitesRecorded, 4);
  assert.equal(sum.meanProbingDepth, 3.8);
  assert.equal(sum.maxProbingDepth, 6);
  assert.equal(sum.bleedingPercent, 50);
  assert.equal(sum.plaquePercent, 25);
  assert.equal(sum.sites4mmPlus, 2);
  assert.equal(sum.sitesAtOrAboveAlert, 1);
  assert.equal(sum.mobileTeeth, 1);
  assert.equal(sum.furcationTeeth, 1);
  assert.equal(sum.teeth, 2);
  assert.equal(summarizePerio([], [], 5).meanProbingDepth, null);
});

test('perio comparison flags changes of 2 mm or more', () => {
  const before = [site(16, 'MB', 4, 0), site(16, 'B', 3, 0), site(36, 'L', 6, 1), site(46, 'B', 3, null)];
  const after = [site(16, 'MB', 5, 1), site(16, 'B', 4, 0), site(36, 'L', 3, 1), site(46, 'B', 5, null)];
  const r = comparePerio(before, after);
  assert.deepEqual(r.worse.map((c) => [c.tooth, c.site, c.delta]), [[16, 'MB', 2], [46, 'B', 2]]);
  assert.deepEqual(r.better.map((c) => [c.tooth, c.site, c.delta]), [[36, 'L', -3]]);
});

test('bridge parts must come as a set in one arch', () => {
  validateBridge([{ tooth: 34, code: 'bridge_abutment' }, { tooth: 35, code: 'bridge_pontic' }, { tooth: 36, code: 'bridge_abutment' }]);
  validateBridge([{ tooth: 36, code: 'caries' }]);
  assert.throws(() => validateBridge([{ tooth: 35, code: 'bridge_pontic' }]), /abutment and one pontic/);
  assert.throws(() => validateBridge([{ tooth: 14, code: 'bridge_abutment' }, { tooth: 45, code: 'bridge_pontic' }]), /both arches/);
  assert.throws(() => validateBridge([{ tooth: 14, code: 'bridge_abutment' }, { tooth: 14, code: 'bridge_pontic' }]), /only once/);
});
