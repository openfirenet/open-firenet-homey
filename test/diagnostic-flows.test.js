const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  registerStoveFlows,
  triggerStoveFlows,
} = require('../drivers/stove/flows');

function harness(locale = 'en') {
  const events = [];
  const listeners = new Map();
  const searches = new Map();
  const strings = require(`../locales/${locale}.json`);
  const card = (id) => ({
    registerRunListener: (run) => listeners.set(id, run),
    registerArgumentAutocompleteListener: (argument, search) =>
      searches.set(id, search),
    trigger: (device, tokens, state) =>
      events.push({ id, device, tokens, state }),
  });
  const homey = {
    flow: {
      getDeviceTriggerCard: card,
      getConditionCard: card,
      getActionCard: card,
    },
    __: (key, { code } = {}) => {
      const [group, item] = key.split('.');
      return strings[group][item].replace('__code__', code);
    },
  };
  registerStoveFlows(homey);
  const device = { homey, bridgeSnapshot: () => null };
  const observe = (before, after, connection = {}, target = device) =>
    triggerStoveFlows(
      target,
      { state: after, fresh: true, stoveConnected: true, ...connection },
      {
        previousLinkedState:
          connection.fresh === false || connection.stoveConnected === false
            ? null
            : before,
        bridgeReachabilityChange: null,
        stoveConnectionChange: null,
      },
    );
  return { device, events, listeners, searches, observe };
}

function state(diagnostics) {
  return {
    controls: {},
    telemetry: {},
    stove: { hasError: false, errorCode: 0, warningCode: 0, ...diagnostics },
  };
}

test('reports a new error and its raw tokens, then deduplicates the mask and subcode', async () => {
  const { observe, events } = harness();
  const clear = state();
  const fault = state({ hasError: true, errorCode: 8, errorSubCode: 3 });
  for (const [before, after] of [
    [null, fault],
    [clear, fault],
    [fault, fault],
    [fault, state({ ...fault.stove, errorSubCode: 4 })],
    [fault, state({ hasError: true, errorCode: 0x40000000, errorSubCode: 0 })],
    [fault, state({ hasError: null, errorCode: null })],
    [clear, state({ hasError: true, errorCode: null })],
    [fault, clear],
  ])
    await observe(before, after);
  const errors = events.filter(({ id }) => id === 'stove_error_detected');
  assert.deepEqual(
    errors.map(({ tokens }) => tokens),
    [
      { error_code: 8, error_subcode: 3, error_message: 'Ignition failed' },
      { error_code: 0x40000000, error_message: '' },
      { error_message: '' },
    ],
  );
  assert.equal(
    events.filter(({ state }) => state.events?.includes('error_cleared'))
      .length,
    1,
  );
  assert.equal(
    events.some(({ id }) => id === 'stove_out_of_pellets'),
    false,
  );
});

test('classifies out-of-pellets in a combined mask and matches only newly active named bits', async () => {
  const { observe, events, listeners, searches, device } = harness('fr');
  const empty = state({ hasError: true, errorCode: 9 });
  const additional = state({
    hasError: true,
    errorCode: 11,
    numericLink: true,
  });
  await observe(state(), empty);
  await observe(empty, additional);
  const pelletEvents = events.filter(({ id }) => id === 'stove_out_of_pellets');
  assert.equal(pelletEvents.length, 1);
  assert.equal(
    pelletEvents[0].tokens.error_message,
    'Manque de granulés, Échec de l’allumage',
  );
  const [first, next] = events.filter(
    ({ id }) => id === 'stove_specific_error',
  );
  const named = searches.get('stove_specific_error')('granulés')[0];
  const exact = searches.get('stove_specific_error')('11')[0];
  const filter = listeners.get('stove_specific_error');
  assert.equal(filter({ error: named }, first.state), true);
  assert.equal(filter({ error: named }, next.state), false);
  assert.equal(filter({ error: exact }, next.state), true);
  device.bridgeSnapshot = () => ({
    state: additional,
    fresh: true,
    stoveConnected: true,
  });
  assert.equal(
    listeners.get('stove_specific_error_active')({ device, error: named }),
    true,
  );
  assert.equal(listeners.get('stove_out_of_pellets_active')({ device }), true);
  device.bridgeSnapshot = () => ({
    state: additional,
    fresh: false,
    stoveConnected: true,
  });
  assert.throws(
    () => listeners.get('stove_out_of_pellets_active')({ device }),
    /indisponible/,
  );
});

test('warning bits and lid changes stay separate and require known linked observations', async () => {
  const { observe, events, device, listeners } = harness();
  const clear = state({ hopperLidOpen: false });
  const open = state({ hopperLidOpen: true, warningCode: 3 });
  const partial = state({ hopperLidOpen: true, warningCode: 2 });
  const unknown = state({
    hopperLidOpen: null,
    warningCode: null,
    hasError: null,
  });
  await observe(clear, open);
  await observe(open, partial);
  await observe(partial, clear);
  await observe(unknown, open);
  await observe(clear, open, { stoveConnected: false });
  await observe(clear, open, { fresh: false });
  await observe(null, open);
  const warning = events.filter(({ id }) => id === 'stove_warning_detected');
  assert.deepEqual(
    warning.map(({ tokens }) => tokens),
    [
      {
        warning_code: 3,
        warning_message: 'Room sensor signal lost, Pellet hopper lid open',
      },
    ],
  );
  for (const event of ['lid_opened', 'lid_closed'])
    assert.equal(
      events.filter(({ state }) => state.events?.includes(event)).length,
      1,
    );
  device.bridgeSnapshot = () => ({
    state: unknown,
    fresh: true,
    stoveConnected: true,
  });
  assert.throws(
    () => listeners.get('stove_status')({ device, selection: 'lid_closed' }),
    /unavailable/,
  );
});
