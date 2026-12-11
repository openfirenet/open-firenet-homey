const assert = require('node:assert/strict');
const { test } = require('node:test');
const { stoveCapabilities } = require('../drivers/stove/capabilities');
const manifest = require('../drivers/stove/driver.compose.json');
const { normalizeState } = require('../lib/normalize-state');
const fixture = require('./fixtures/state-5.4.0.json');

test('publishes native and custom readings with their observed units', () => {
  const values = stoveCapabilities({
    state: normalizeState(fixture),
    fresh: true,
    bridgeReachable: true,
    stoveConnected: true,
  });
  assert.deepEqual(
    Object.keys(values).sort(),
    [...manifest.capabilities].sort(),
  );
  assert.equal(values.onoff, false);
  assert.equal(values.combustion_active, true);
  assert.equal(values.measure_temperature, 22.5);
  assert.equal(values.heating_power, 70);
  assert.equal(values.actual_heating_power, 0);
  assert.equal(values.pellets_consumed, 7065);
});

test('suppresses stale stove values while preserving a known connection loss', () => {
  const values = stoveCapabilities({
    state: normalizeState(fixture),
    fresh: false,
    bridgeReachable: false,
    stoveConnected: null,
  });
  assert.equal(values.measure_temperature, undefined);
  assert.equal(values.onoff, undefined);
  assert.equal(values.stove_connected, null);
  assert.equal(values.bridge_reachable, false);
});
