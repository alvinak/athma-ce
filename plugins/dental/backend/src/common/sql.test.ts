import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SqlParams, toCamel, isUuid } from './sql';

test('SqlParams numbers placeholders in order', () => {
  const q = new SqlParams();
  q.where('tenant_id = {}::uuid', 't1').where('active = true').where('category = {}', 'restorative');
  assert.equal(q.whereSql(), 'WHERE tenant_id = $1::uuid AND active = true AND category = $2');
  assert.deepEqual(q.values, ['t1', 'restorative']);
  assert.equal(q.bind(10), '$3');
  assert.equal(new SqlParams().whereSql(), '');
});

test('toCamel converts keys and bigint', () => {
  assert.deepEqual(toCamel({ tenant_id: 'x', per_tooth_minutes: 5, total: 3n }), { tenantId: 'x', perToothMinutes: 5, total: 3 });
});

test('isUuid', () => {
  assert.equal(isUuid('11111111-1111-1111-1111-111111111111'), true);
  assert.equal(isUuid('nope'), false);
});
