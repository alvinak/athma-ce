import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PlanRuleError, applyDecisions, assertPlanAction, estimateTotals, itemAmounts, needsApproval,
  progressStatus, toMinor, validateItemFields, validatePhases, type PricedItem,
} from './treatment-plan';
import { ConsentRuleError, ageInYears, consentText, localized, validateSigner } from './consent';

const item = (over: Partial<PricedItem>): PricedItem => ({
  id: 'x', phase: 1, status: 'proposed', alternativeGroup: null, toothScope: 'tooth', teeth: [36],
  unitPriceMinor: 100_00, discountMinor: 0, ...over,
});

test('plan actions follow the status flow', () => {
  assertPlanAction('draft', 'edit');
  assertPlanAction('draft', 'submit');
  assertPlanAction('pending_approval', 'approve');
  assertPlanAction('approved', 'present');
  assertPlanAction('presented', 'decide');
  assertPlanAction('partially_accepted', 'order');
  assert.throws(() => assertPlanAction('approved', 'edit'), PlanRuleError);
  assert.throws(() => assertPlanAction('draft', 'present'), /draft plan cannot be presented/);
  assert.throws(() => assertPlanAction('superseded', 'revise'), PlanRuleError);
  assert.throws(() => assertPlanAction('completed', 'cancel'), PlanRuleError);
});

test('approval threshold: 0 is off, otherwise the maximum total must exceed it', () => {
  assert.equal(needsApproval(9_999_99, 0), false);
  assert.equal(needsApproval(50_000_00, 50_000_00), false);
  assert.equal(needsApproval(50_000_01, 50_000_00), true);
});

test('item amounts: per tooth for multi-tooth items, discount capped at gross', () => {
  assert.deepEqual(itemAmounts({ toothScope: 'multi_tooth', teeth: [11, 21, 22], unitPriceMinor: 5_000_00, discountMinor: 1_000_00 }),
    { quantity: 3, grossMinor: 15_000_00, discountMinor: 1_000_00, netMinor: 14_000_00 });
  assert.deepEqual(itemAmounts({ toothScope: 'quadrant', teeth: [36, 37], unitPriceMinor: 2_000_00, discountMinor: 0 }).quantity, 1);
  assert.equal(itemAmounts({ toothScope: 'tooth', teeth: [36], unitPriceMinor: 100, discountMinor: 500 }).netMinor, 0);
  assert.equal(itemAmounts({ toothScope: 'tooth', teeth: [36], unitPriceMinor: null, discountMinor: 0 }).netMinor, 0);
});

test('estimate totals: alternative groups give a range; declined items are left out', () => {
  const items = [
    item({ id: 'a', unitPriceMinor: 1_800_00 }),
    item({ id: 'b', alternativeGroup: 'tooth 46', unitPriceMinor: 8_000_00, phase: 2 }),     // RCT + crown
    item({ id: 'c', alternativeGroup: 'tooth 46', unitPriceMinor: 25_000_00, phase: 2 }),    // implant
    item({ id: 'd', status: 'declined', unitPriceMinor: 99_000_00 }),
    item({ id: 'e', unitPriceMinor: null }),
  ];
  const t = estimateTotals(items);
  assert.equal(t.totalMinMinor, 9_800_00);
  assert.equal(t.totalMaxMinor, 26_800_00);
  assert.equal(t.unpricedItems, 1);
  assert.deepEqual(t.phases, [{ phase: 1, totalMinMinor: 1_800_00, totalMaxMinor: 1_800_00 }, { phase: 2, totalMinMinor: 8_000_00, totalMaxMinor: 25_000_00 }]);
  const after = estimateTotals([{ ...items[0]!, status: 'completed' }, { ...items[1]!, status: 'accepted' }, { ...items[2]!, status: 'declined' }]);
  assert.equal(after.acceptedMinor, 9_800_00);
  assert.equal(after.completedMinor, 1_800_00);
  assert.equal(after.totalMaxMinor, 9_800_00);
});

test('decisions: one option per alternative group, every item decided, plan status follows', () => {
  const items = [
    { id: 'a', status: 'proposed' as const, alternativeGroup: null },
    { id: 'b', status: 'proposed' as const, alternativeGroup: 'g' },
    { id: 'c', status: 'proposed' as const, alternativeGroup: 'g' },
  ];
  const all = applyDecisions(items, [{ itemId: 'a', decision: 'accepted' }, { itemId: 'b', decision: 'declined' }, { itemId: 'c', decision: 'accepted' }]);
  assert.equal(all.planStatus, 'accepted');
  const part = applyDecisions(items, [{ itemId: 'a', decision: 'deferred' }, { itemId: 'b', decision: 'accepted' }, { itemId: 'c', decision: 'declined' }]);
  assert.equal(part.planStatus, 'partially_accepted');
  const none = applyDecisions(items, [{ itemId: 'a', decision: 'declined' }, { itemId: 'b', decision: 'declined' }, { itemId: 'c', decision: 'declined' }]);
  assert.equal(none.planStatus, 'declined');
  assert.throws(() => applyDecisions(items, [{ itemId: 'a', decision: 'accepted' }, { itemId: 'b', decision: 'accepted' }, { itemId: 'c', decision: 'accepted' }]), /Only one option/);
  assert.throws(() => applyDecisions(items, [{ itemId: 'a', decision: 'accepted' }]), /2 missing/);
  assert.throws(() => applyDecisions(items, [{ itemId: 'z', decision: 'accepted' }]), /not an open item/);
  assert.throws(() => applyDecisions([{ id: 'a', status: 'ordered', alternativeGroup: null }], []), /revise the plan/);
});

test('progress: in progress once ordered, completed when nothing accepted is outstanding', () => {
  assert.equal(progressStatus('accepted', [{ status: 'accepted' }, { status: 'declined' }]), 'accepted');
  assert.equal(progressStatus('accepted', [{ status: 'ordered' }, { status: 'accepted' }]), 'in_progress');
  assert.equal(progressStatus('in_progress', [{ status: 'completed' }, { status: 'deferred' }]), 'completed');
  assert.equal(progressStatus('in_progress', [{ status: 'accepted' }, { status: 'cancelled' }]), 'in_progress');
  assert.equal(progressStatus('superseded', [{ status: 'completed' }]), 'superseded');
});

test('item fields and phases', () => {
  assert.deepEqual(validateItemFields({}, [1, 2]), { phase: 1, urgency: 'routine', alternativeGroup: null, discountMinor: 0, notes: null });
  assert.throws(() => validateItemFields({ phase: 3 }, [1, 2]), /phase must be one of/);
  assert.throws(() => validateItemFields({ urgency: 'now' }, [1]), /urgency/);
  assert.throws(() => validateItemFields({ discountMinor: 1.5 }, [1]), /discountMinor/);
  assert.deepEqual(validatePhases([{ name: 'Urgent' }, { name: ' Restorative ' }]), [{ phase: 1, name: 'Urgent' }, { phase: 2, name: 'Restorative' }]);
  assert.throws(() => validatePhases([]), /non-empty/);
  assert.throws(() => validatePhases([{ name: '' }]), /needs a name/);
  assert.equal(toMinor('1800.50'), 1_800_50);
  assert.equal(toMinor(0.1 + 0.2), 30);
});

test('consent signer: minors need a guardian with name and relation', () => {
  const on = new Date('2026-12-11T10:00:00Z');
  assert.equal(ageInYears('2008-12-11', on), 18);
  assert.equal(ageInYears('2008-12-12', on), 17);
  assert.equal(validateSigner({}, '1985-01-01', 18, on).signer, 'patient');
  assert.equal(validateSigner({}, null, 18, on).minor, false);
  assert.throws(() => validateSigner({ signer: 'patient' }, '2015-05-01', 18, on), /must sign/);
  assert.throws(() => validateSigner({}, '2015-05-01', 18, on), /guardianName is required/);
  assert.throws(() => validateSigner({ guardianName: 'R. Nair', guardianRelation: 'uncle' }, '2015-05-01', 18, on), ConsentRuleError);
  const g = validateSigner({ guardianName: 'R. Nair', guardianRelation: 'parent' }, '2015-05-01', 18, on);
  assert.equal(g.signer, 'guardian');
  assert.equal(g.minor, true);
});

test('consent text: language fallback and a stable canonical string', () => {
  assert.equal(localized({ en: 'Hello', ar: 'مرحبا' }, 'ar'), 'مرحبا');
  assert.equal(localized({ en: 'Hello' }, 'ml'), 'Hello');
  const base = { templateCode: 'T', version: 1, language: 'en', title: 't', content: 'c', legalText: '', photoUse: false };
  assert.equal(consentText({ ...base, procedures: ['D-7140', 'D-6010'] }), consentText({ ...base, procedures: ['D-6010', 'D-7140'] }));
  assert.notEqual(consentText({ ...base, procedures: [] }), consentText({ ...base, procedures: [], photoUse: true }));
});
