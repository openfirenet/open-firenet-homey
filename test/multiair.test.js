const assert = require('node:assert/strict');
const { test } = require('node:test');
const { supportsMultiAir, fanLevelFromSpeed } = require('../lib/multiair');
const { normalizeState } = require('../lib/normalize-state');
const fixture = require('./fixtures/state-5.4.0.json');

test('uses brand-specific models and respects a declared installation', () => {
  const state = normalizeState(fixture);
  assert.equal(supportsMultiAir(state, false), true);
  state.stove.brand = 'ANIMO';
  state.stove.modelId = 4;
  assert.equal(supportsMultiAir(state, false), false);
  assert.equal(supportsMultiAir(state, true), true);
  state.stove.numericLink = true;
  assert.equal(supportsMultiAir(state, true), false);
});

test('maps exact manual speed increments without rounding invalid input', () => {
  assert.deepEqual(
    [0.2, 0.4, 0.6, 0.8, 1].map(fanLevelFromSpeed),
    [1, 2, 3, 4, 5],
  );
  for (const input of [0, 0.3, 1.1, '0.2', null])
    assert.equal(fanLevelFromSpeed(input), null);
});
