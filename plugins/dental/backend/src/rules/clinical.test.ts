import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChartEntryLike } from './tooth-state';
import {
  assertUniqueCanals, completionEntries, findingsTreatedBy, quadrantNumber, validateCanal, validateMaterial,
  validateProcedureSite, ProcedureRuleError,
} from './procedures';
import { DENTAL_DIAGNOSES, validateDiagnosis, DiagnosisRuleError } from './diagnoses';
import { acceptedFile, parseTeeth, validateImageMeta, ImageRuleError, MAX_IMAGE_BYTES } from './images';

const composite = { toothScope: 'surface' as const, requiresSurfaces: true, resultingCondition: 'restoration_composite' };
const crown = { toothScope: 'tooth' as const, requiresSurfaces: false, resultingCondition: 'crown' };

test('procedure site: tooth and surface scopes', () => {
  assert.deepEqual(validateProcedureSite(composite, { teeth: [36], surfaces: 'om' }), { teeth: [36], surfaces: 'MO', quadrant: null, arch: null });
  assert.throws(() => validateProcedureSite(composite, { teeth: [36] }), ProcedureRuleError);
  assert.throws(() => validateProcedureSite(composite, { teeth: [36, 37], surfaces: 'O' }), /exactly one tooth/);
  assert.throws(() => validateProcedureSite(composite, { teeth: [11], surfaces: 'O' }), /O/); // no occlusal on an incisor
  assert.throws(() => validateProcedureSite(crown, { teeth: [36], surfaces: 'O' }), /whole tooth/);
  assert.deepEqual(validateProcedureSite(crown, { teeth: [36] }).teeth, [36]);
});

test('procedure site: quadrant, arch, mouth and multi-tooth', () => {
  const srp = { toothScope: 'quadrant' as const, requiresSurfaces: false, resultingCondition: null };
  assert.equal(validateProcedureSite(srp, { quadrant: 3 }).quadrant, 3);
  assert.equal(validateProcedureSite(srp, { teeth: [75] }).quadrant, 3);
  assert.throws(() => validateProcedureSite(srp, { quadrant: 2, teeth: [36] }), /quadrant 2/);
  assert.throws(() => validateProcedureSite(srp, {}), /quadrant/);
  const denture = { toothScope: 'arch' as const, requiresSurfaces: false, resultingCondition: 'denture' };
  assert.deepEqual(validateProcedureSite(denture, { teeth: [14, 15] }), { teeth: [14, 15], surfaces: '', quadrant: null, arch: 'upper' });
  assert.throws(() => validateProcedureSite(denture, { arch: 'upper' }), /needs the teeth/);
  assert.throws(() => validateProcedureSite(denture, { arch: 'upper', teeth: [36] }), /upper arch/);
  const bleach = { toothScope: 'arch' as const, requiresSurfaces: false, resultingCondition: null };
  assert.equal(validateProcedureSite(bleach, { arch: 'lower' }).arch, 'lower');
  const prophy = { toothScope: 'mouth' as const, requiresSurfaces: false, resultingCondition: null };
  assert.throws(() => validateProcedureSite(prophy, { teeth: [11] }), /whole mouth/);
  const multi = { toothScope: 'multi_tooth' as const, requiresSurfaces: false, resultingCondition: null };
  assert.throws(() => validateProcedureSite(multi, { teeth: [11, 11] }), /twice/);
  assert.equal(quadrantNumber(85), 4);
});

test('completion entries chart the resulting condition per tooth', () => {
  assert.deepEqual(completionEntries({ teeth: [36], surfaces: 'MO', resultingCondition: 'restoration_composite' }), [
    { tooth: 36, code: 'restoration_composite', surfaces: 'MO' },
  ]);
  assert.deepEqual(completionEntries({ teeth: [46], surfaces: '', resultingCondition: 'root_canal' }), [{ tooth: 46, code: 'root_canal', surfaces: '' }]);
  assert.deepEqual(completionEntries({ teeth: [14, 15], surfaces: '', resultingCondition: 'denture' }).map((x) => x.tooth), [14, 15]);
  assert.deepEqual(completionEntries({ teeth: [], surfaces: '', resultingCondition: null }), []);
});

const f = (id: string, tooth: number, code: string, surfaces = ''): ChartEntryLike =>
  ({ id, tooth, code, surfaces, status: 'present', recordedAt: '2026-01-01' });

test('findings treated by a result', () => {
  const present = [f('c1', 36, 'caries', 'MO'), f('c2', 36, 'caries', 'DO'), f('r1', 36, 'restoration_amalgam', 'O'), f('rc', 36, 'root_canal'), f('x', 37, 'caries', 'O')];
  assert.deepEqual(findingsTreatedBy({ tooth: 36, code: 'restoration_composite', surfaces: 'MO' }, present).sort(), ['c1', 'r1']);
  assert.deepEqual(findingsTreatedBy({ tooth: 36, code: 'crown', surfaces: '' }, present).sort(), ['c1', 'c2', 'r1']);
  assert.deepEqual(findingsTreatedBy({ tooth: 36, code: 'extracted', surfaces: '' }, present).sort(), ['c1', 'c2', 'r1', 'rc']);
  assert.deepEqual(findingsTreatedBy({ tooth: 36, code: 'root_canal', surfaces: '' }, present), []);
});

test('materials need a lot for implants and must not be expired', () => {
  const used = new Date('2026-12-11T10:00:00Z');
  assert.equal(validateMaterial({ kind: 'implant', product: 'Implant 4.1x10', lotNumber: 'L123', expiryDate: '2028-01-31', tooth: 36 }, used).lotNumber, 'L123');
  assert.throws(() => validateMaterial({ kind: 'implant', product: 'Implant 4.1x10' }, used), /lot or serial/);
  assert.throws(() => validateMaterial({ kind: 'bone_graft', product: 'Xenograft', lotNumber: 'B1', expiryDate: '2026-12-10' }, used), /expired/);
  assert.equal(validateMaterial({ kind: 'restorative', product: 'Composite A2' }, used).lotNumber, null);
  assert.throws(() => validateMaterial({ kind: 'glue', product: 'x' }, used), /kind/);
});

test('endodontic canals', () => {
  const c = validateCanal({ canal: 'MB2', workingLengthMm: 21.5, masterApicalFile: 25, obturation: 'warm_vertical' }, [26]);
  assert.equal(c.tooth, 26);
  assert.throws(() => validateCanal({ canal: 'MB', workingLengthMm: 21.3 }, [26]), /0.5 mm/);
  assert.throws(() => validateCanal({ tooth: 16, canal: 'MB' }, [26]), /not a tooth/);
  assert.throws(() => validateCanal({ canal: 'X' }, [26]), /canal/);
  assert.throws(() => assertUniqueCanals([c, c]), /twice/);
});

test('diagnoses', () => {
  assert.equal(validateDiagnosis({ icdCode: 'k02.1', teeth: [36] }).label, 'Caries of dentine');
  assert.equal(validateDiagnosis({ icdCode: 'K05.3' }).teeth.length, 0);
  assert.throws(() => validateDiagnosis({ icdCode: 'K99.9' }), /give a label/);
  assert.equal(validateDiagnosis({ icdCode: 'K99.9', label: 'Something rare' }).label, 'Something rare');
  assert.throws(() => validateDiagnosis({ icdCode: 'caries' }), DiagnosisRuleError);
  assert.throws(() => validateDiagnosis({ icdCode: 'K02.1', teeth: [19] }), DiagnosisRuleError);
  assert.equal(new Set(DENTAL_DIAGNOSES.map((d) => d.code)).size, DENTAL_DIAGNOSES.length);
});

test('image files and metadata', () => {
  assert.deepEqual(acceptedFile('PA 36.JPG', 1000), { extension: '.jpg', mimeType: 'image/jpeg' });
  assert.equal(acceptedFile('scan.dcm', 10).mimeType, 'application/dicom');
  assert.throws(() => acceptedFile('virus.exe', 10), ImageRuleError);
  assert.throws(() => acceptedFile('big.zip', MAX_IMAGE_BYTES + 1), /200 MB/);
  assert.deepEqual(parseTeeth('36, 37 36'), [36, 37]);
  const now = new Date('2026-12-11T10:00:00Z');
  assert.equal(validateImageMeta({ modality: 'periapical', teeth: '36', doseValue: '5' }, now).doseUnit, 'uSv');
  assert.throws(() => validateImageMeta({ modality: 'intraoral_photo', doseValue: 5 }, now), /radiographs only/);
  assert.throws(() => validateImageMeta({ modality: 'xray' }, now), /modality/);
  assert.throws(() => validateImageMeta({ modality: 'opg', takenAt: '2027-01-01' }, now), /future/);
});
