import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BillingRuleError, assertCanPost, chargeNote, majorToMinor, procedureCharge, rcmAmounts, siteText } from './billing';
import { RxRuleError, drugFamilies, renderInstruction, rxWarnings, unacknowledged, validateRxItems, type RxDrug } from './rx-safety';
import { LabRuleError, addDays, caseNumber, isOverdue, labActions, labTransition, validateLabFields } from './lab';

// ─── Billing ────────────────────────────────────────────────────────────────

test('only completed, unposted procedures can be charged', () => {
  assertCanPost('completed', 'not_posted', 'procedure');
  assertCanPost('completed', 'failed', 'procedure');
  assertCanPost('completed', 'posting', 'procedure');
  assert.throws(() => assertCanPost('ordered', 'not_posted', 'procedure'), BillingRuleError);
  assert.throws(() => assertCanPost('completed', 'posted', 'procedure'), /already charged/);
  assert.throws(() => assertCanPost('sent', 'not_posted', 'lab case'), /once the work is received/);
  assertCanPost('fitted', 'not_posted', 'lab case');
});

test('charge price: plan, then fee schedule, then list price; per tooth for multi-tooth', () => {
  assert.deepEqual(procedureCharge({ toothScope: 'tooth', teeth: [36], plan: { unitPriceMinor: 1500_00, discountMinor: 200_00 }, scheduleMinor: 9, listMinor: 9 }),
    { quantity: 1, unitPriceMinor: 1500_00, grossMinor: 1300_00, discountMinor: 200_00, source: 'plan' });
  assert.equal(procedureCharge({ toothScope: 'tooth', teeth: [36], plan: { unitPriceMinor: null, discountMinor: 0 }, scheduleMinor: 800_00, listMinor: 900_00 }).source, 'fee_schedule');
  const multi = procedureCharge({ toothScope: 'multi_tooth', teeth: [11, 21, 22], listMinor: 600_00 });
  assert.deepEqual([multi.quantity, multi.grossMinor, multi.source], [3, 1800_00, 'list_price']);
  assert.throws(() => procedureCharge({ toothScope: 'mouth', teeth: [] }), /No price/);
  // A discount never makes the amount negative.
  assert.equal(procedureCharge({ toothScope: 'tooth', teeth: [1], plan: { unitPriceMinor: 100, discountMinor: 500 } }).grossMinor, 0);
});

test('RCM amounts: discounted lines go as one unit at the net amount', () => {
  assert.deepEqual(rcmAmounts({ quantity: 3, unitPriceMinor: 600_00, grossMinor: 1800_00, discountMinor: 0, source: 'list_price' }),
    { quantity: 3, unitPrice: 600, grossAmount: 1800 });
  assert.deepEqual(rcmAmounts({ quantity: 2, unitPriceMinor: 1000_00, grossMinor: 1500_50, discountMinor: 499_50, source: 'plan' }),
    { quantity: 1, unitPrice: 1500.5, grossAmount: 1500.5 });
});

test('charge note and site text', () => {
  assert.equal(siteText({ teeth: [36], surfaces: 'MO' }), 'tooth 36 MO');
  assert.equal(siteText({ teeth: [21, 11] }), 'teeth 11, 21');
  assert.equal(siteText({ teeth: [], quadrant: 3 }), 'quadrant 3');
  assert.equal(siteText({ teeth: [], arch: 'upper' }), 'upper arch');
  assert.equal(siteText({ teeth: [] }), 'whole mouth');
  const note = chargeNote({ code: 'D-2392', name: 'Composite', teeth: [36], surfaces: 'MO', currency: 'INR',
    line: { quantity: 1, unitPriceMinor: 2400_00, grossMinor: 2000_00, discountMinor: 400_00, source: 'plan' } });
  assert.equal(note, 'Dental: D-2392 Composite · tooth 36 MO · 1 × 2400.00 less discount 400.00 INR · price from treatment plan');
  assert.equal(majorToMinor('1234.5'), 123450);
  assert.equal(majorToMinor(null), null);
  assert.equal(majorToMinor('abc'), null);
});

// ─── Rx safety ──────────────────────────────────────────────────────────────

const amox: RxDrug = { drugName: 'Amoxicillin', genericName: 'Amoxicillin', drugClass: 'Antibiotic',
  interactions: ['Oral contraceptives', 'Warfarin', 'Methotrexate'], contraindications: ['Penicillin allergy'] };
const ibu: RxDrug = { drugName: 'Ibuprofen', genericName: 'Ibuprofen', drugClass: 'NSAID',
  interactions: ['Aspirin', 'Warfarin', 'ACE inhibitors', 'Lithium'], contraindications: ['Active GI bleeding', 'Severe renal impairment', 'Third trimester pregnancy'] };
const metro: RxDrug = { drugName: 'Metronidazole', genericName: 'Metronidazole', interactions: ['Warfarin', 'Alcohol'] };
const none = { alerts: [], allergies: [], currentMedications: [] };

test('drug families come from names and class', () => {
  assert.deepEqual(drugFamilies(amox), ['penicillin']);
  assert.deepEqual(drugFamilies({ drugName: 'Brufen', drugClass: 'NSAID' }), ['nsaid']);
  assert.deepEqual(drugFamilies({ drugName: 'Lignocaine 2% with adrenaline' }), ['local_anaesthetic']);
  assert.deepEqual(drugFamilies({ drugName: 'Paracetamol' }), []);
});

test('alerts produce warnings for the matching drug families', () => {
  const w = rxWarnings([amox, ibu], { ...none, alerts: ['penicillin_allergy', 'anticoagulant', 'pregnancy', 'kidney_disease'] });
  const keys = w.map((x) => x.key);
  assert.ok(keys.includes('penicillin_allergy:amoxicillin'));
  assert.ok(keys.includes('anticoagulant:ibuprofen'));
  assert.ok(keys.includes('pregnancy:ibuprofen'));
  assert.ok(keys.includes('pregnancy:contra:ibuprofen'));
  assert.ok(keys.includes('kidney_disease:contra:ibuprofen'));
  assert.equal(w[0]!.severity, 'high'); // high first
  assert.deepEqual(rxWarnings([amox, ibu], none), []);
  assert.ok(rxWarnings([metro], { ...none, alerts: ['anticoagulant'] }).some((x) => x.key === 'anticoagulant:metronidazole' && x.severity === 'moderate'));
});

test('free-text allergies and current medications are matched', () => {
  const w = rxWarnings([amox], { alerts: [], allergies: ['Penicillin', 'Sulfa drugs', 'Fall risk'], currentMedications: ['Warfarin 5mg OD', 'Metformin 1000mg BID'] });
  assert.deepEqual(w.map((x) => x.key).sort(), ['allergy:penicillin:amoxicillin', 'interaction:warfarin:amoxicillin']);
  assert.equal(rxWarnings([ibu], { ...none, currentMedications: ['Aspirin 75mg'] })[0]!.key, 'interaction:aspirin:ibuprofen');
});

test('duplicates in one prescription are flagged', () => {
  const w = rxWarnings([ibu, { drugName: 'Diclofenac', genericName: 'Diclofenac', drugClass: 'NSAID' }, ibu], none);
  assert.ok(w.some((x) => x.key === 'duplicate:ibuprofen'));
  assert.ok(w.some((x) => x.key === 'duplicate:nsaid'));
});

test('acknowledgement and item validation', () => {
  const w = rxWarnings([amox], { ...none, alerts: ['penicillin_allergy'] });
  assert.equal(unacknowledged(w, []).length, 1);
  assert.equal(unacknowledged(w, ['penicillin_allergy:amoxicillin']).length, 0);
  assert.throws(() => validateRxItems([]), RxRuleError);
  assert.throws(() => validateRxItems([{ drugName: 'X', dosage: '1', route: 'nasal', frequency: 'OD' }]), /route must be/);
  assert.throws(() => validateRxItems([{ drugName: 'X', route: 'oral', frequency: 'OD' }]), /dosage is required/);
  const [item] = validateRxItems([{ drugName: ' Amoxicillin ', dosage: '500 mg', route: 'Oral', frequency: 'TDS', duration: '5 days' }]);
  assert.equal(item!.drugName, 'Amoxicillin');
  assert.equal(item!.route, 'oral');
  assert.equal(item!.quantity, null);
});

test('instructions fall back to English', () => {
  const t = { en: { title: 'After extraction', body: 'Bite on gauze.' }, ar: { title: 'بعد الخلع', body: 'اعضض على الشاش.' } };
  assert.equal(renderInstruction(t, 'ar').language, 'ar');
  assert.deepEqual(renderInstruction(t, 'ml'), { title: 'After extraction', body: 'Bite on gauze.', language: 'en' });
  assert.throws(() => renderInstruction({}, 'en'), RxRuleError);
});

// ─── Lab ────────────────────────────────────────────────────────────────────

test('lab status flow', () => {
  assert.equal(labTransition('draft', 'send'), 'sent');
  assert.equal(labTransition('sent', 'receive'), 'received');
  assert.equal(labTransition('received', 'try_in'), 'tried_in');
  assert.equal(labTransition('tried_in', 'fit'), 'fitted');
  assert.equal(labTransition('received', 'fit'), 'fitted');
  assert.equal(labTransition('tried_in', 'remake'), 'remade');
  assert.equal(labTransition('draft', 'edit'), 'draft');
  assert.throws(() => labTransition('fitted', 'remake'), /A fitted lab case cannot be sent for a remake/);
  assert.throws(() => labTransition('received', 'cancel'), LabRuleError);
  assert.deepEqual(labActions('received'), ['try_in', 'fit', 'remake']);
  assert.deepEqual(labActions('cancelled'), []);
});

test('lab fields, due dates and case numbers', () => {
  const f = validateLabFields({ workType: 'crown', teeth: [36, 36], shade: 'a2', material: 'zirconia', dueDate: '2026-12-20', labFeeMinor: 3000_00 });
  assert.deepEqual(f.teeth, [36]);
  assert.equal(f.shade, 'A2');
  assert.throws(() => validateLabFields({ workType: 'crown', teeth: [] }), /A crown needs at least one tooth/);
  assert.throws(() => validateLabFields({ workType: 'implant_crown', teeth: [] }), /An implant crown needs/);
  assert.equal(validateLabFields({ workType: 'complete_denture', teeth: [] }).workType, 'complete_denture');
  assert.throws(() => validateLabFields({ workType: 'crown', teeth: [19] }), /Not an FDI tooth: 19/);
  assert.throws(() => validateLabFields({ workType: 'crown', teeth: [11], shade: 'Z9' }), /Unknown shade/);
  assert.throws(() => validateLabFields({ workType: 'crown', teeth: [11], dueDate: '20-12-2026' }), /YYYY-MM-DD/);
  assert.deepEqual(validateLabFields({ shade: 'B1' }, true), { shade: 'B1' });
  assert.equal(addDays('2026-12-28', 7), '2027-01-04');
  assert.equal(isOverdue('sent', '2026-12-10', '2026-12-11'), true);
  assert.equal(isOverdue('received', '2026-12-10', '2026-12-11'), false);
  assert.equal(isOverdue('sent', null, '2026-12-11'), false);
  assert.equal(caseNumber(2026, 42), 'LC-2026-00042');
});
