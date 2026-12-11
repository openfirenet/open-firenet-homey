const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  observationEvents,
  crosses,
  triggerStoveFlows,
} = require('../drivers/stove/flows');
const { normalizeState } = require('../lib/normalize-state');
const fixture = require('./fixtures/state-5.4.0.json');

test('startup and recovery avoid heating transitions from last-known state', () => {
  const state = normalizeState(fixture);
  const baseline = {
    previousLinkedState: null,
    bridgeReachabilityChange: null,
    stoveConnectionChange: null,
  };
  assert.deepEqual(observationEvents({ state }, baseline).events, []);
  assert.deepEqual(
    observationEvents(
      { state },
      { ...baseline, bridgeReachabilityChange: true },
    ).events,
    ['bridge_restored'],
  );
});

test('requested power, combustion and heating produce distinct observed events', () => {
  const before = normalizeState(fixture);
  const after = normalizeState({
    ...fixture,
    controls: { ...fixture.controls, on: true },
    stove: { ...fixture.stove, state: 'heating' },
  });
  assert.deepEqual(
    observationEvents(
      { state: after },
      {
        previousLinkedState: before,
        bridgeReachabilityChange: null,
        stoveConnectionChange: null,
      },
    ).events,
    ['requested', 'state', 'turned_on', 'heating_started'],
  );
});

test('threshold cards detect only a crossing from a known value', () => {
  assert.ok(crosses(19, 20, 'above', 20));
  assert.ok(crosses(21, 20, 'below', 20));
  assert.equal(crosses(21, 22, 'above', 20), false);
  assert.equal(crosses(null, 20, 'above', 20), false);
  assert.equal(crosses(19, 20, 'invalid', 20), false);
});

test('operating state Flow tokens fall back to English for an unsupported language', async () => {
  const before = normalizeState(fixture);
  const state = normalizeState({
    ...fixture,
    stove: { ...fixture.stove, state: 'heating' },
  });
  for (const [language, expected] of [
    ['fr', 'Chauffage'],
    ['de', 'Heating'],
  ]) {
    const tokens = [];
    const device = {
      homey: {
        i18n: { getLanguage: () => language },
        flow: {
          getDeviceTriggerCard: (id) => ({
            trigger: (_device, values) => {
              if (id === 'stove_enters_state')
                tokens.push(values.operating_state);
            },
          }),
        },
      },
    };
    await triggerStoveFlows(device, { state }, { previousLinkedState: before });
    assert.deepEqual(tokens, [expected]);
  }
});
