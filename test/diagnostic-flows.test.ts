import assert = require('node:assert/strict');
import { test } from 'node:test';
import { registerStoveFlows, triggerStoveFlows } from '../drivers/stove/flows';
import { normalizeState } from '../lib/normalize-state';
import type { NormalizedState } from '../lib/normalize-state';
import type {
  BridgeSnapshot,
  ObservationEvent,
} from '../lib/bridge-coordinator';
import en = require('../locales/en.json');
import fr = require('../locales/fr.json');
import fixture = require('./fixtures/state-5.4.0.json');

type TriggerState = { events?: string[] };
type FlowListener = (
  args: { device?: object; error?: unknown; selection?: string },
  state?: TriggerState,
) => boolean;
type FlowSearch = (query: string) => Promise<unknown[]>;
type DiagnosticSnapshot = Pick<
  BridgeSnapshot,
  'state' | 'fresh' | 'stoveConnected'
>;

function harness(locale = 'en') {
  const events: {
    id: string;
    tokens: Record<string, string | number>;
    state: TriggerState;
  }[] = [];
  const listeners = new Map<string, FlowListener>();
  const listener = (id: string) => {
    const run = listeners.get(id);
    assert.ok(run);
    return run;
  };
  const searches = new Map<string, FlowSearch>();
  const search = (id: string) => {
    const lookup = searches.get(id);
    assert.ok(lookup);
    return lookup;
  };
  const strings = locale === 'fr' ? fr : en;
  const translations = new Map(
    Object.entries(strings).flatMap(([group, items]) =>
      Object.entries(items).map(([key, value]) => [group + '.' + key, value]),
    ),
  );
  const card = (id: string) => ({
    registerRunListener: (run: FlowListener) => listeners.set(id, run),
    registerArgumentAutocompleteListener: (
      _argument: string,
      search: FlowSearch,
    ) => searches.set(id, search),
    trigger: (
      _device: object,
      tokens: Record<string, string | number>,
      state: TriggerState,
    ) => events.push({ id, tokens, state }),
  });
  const homey = {
    flow: {
      getDeviceTriggerCard: card,
      getConditionCard: card,
      getActionCard: card,
    },
    __: (key: string, { code }: { code?: number } = {}) => {
      const message = translations.get(key);
      assert.ok(message);
      return message.replace('__code__', String(code));
    },
  };
  Reflect.apply(registerStoveFlows, undefined, [homey]);
  const device = {
    homey,
    bridgeSnapshot: (): DiagnosticSnapshot | null => null,
  };
  const observe = async (
    before: NormalizedState | null,
    after: NormalizedState,
    connection: Partial<DiagnosticSnapshot> = {},
  ) => {
    const snapshot: BridgeSnapshot = {
      state: after,
      fresh: true,
      stoveConnected: true,
      bridgeReachable: true,
      errorCode: null,
      observedAt: 0,
      validUntil: 2000,
      ...connection,
    };
    const event: ObservationEvent = {
      previousLinkedState:
        !snapshot.fresh || !snapshot.stoveConnected ? null : before,
      bridgeReachabilityChange: null,
      stoveConnectionChange: null,
    };
    await Reflect.apply(triggerStoveFlows, undefined, [
      device,
      snapshot,
      event,
    ]);
  };
  return { device, events, listener, search, observe };
}

function state(
  diagnostics: Partial<NormalizedState['stove']> = {},
): NormalizedState {
  const normalized = normalizeState(fixture);
  return {
    ...normalized,
    stove: {
      ...normalized.stove,
      hasError: false,
      errorCode: 0,
      warningCode: 0,
      ...diagnostics,
    },
  };
}

void test('reports a new error and its raw tokens, then deduplicates the mask and subcode', async () => {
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
  ] as const)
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

void test('classifies out-of-pellets in a combined mask and matches only newly active named bits', async () => {
  const { observe, events, listener, search, device } = harness('fr');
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
    pelletEvents[0]?.tokens.error_message,
    'Manque de granulés, Échec de l’allumage',
  );
  const [first, next] = events.filter(
    ({ id }) => id === 'stove_specific_error',
  );
  assert.ok(first && next);
  const named = (await search('stove_specific_error')('granulés'))[0];
  const exact = (await search('stove_specific_error')('11'))[0];
  const filter = listener('stove_specific_error');
  assert.equal(filter({ error: named }, first.state), true);
  assert.equal(filter({ error: named }, next.state), false);
  assert.equal(filter({ error: exact }, next.state), true);
  device.bridgeSnapshot = () => ({
    state: additional,
    fresh: true,
    stoveConnected: true,
  });
  assert.equal(
    listener('stove_specific_error_active')({ device, error: named }),
    true,
  );
  assert.equal(listener('stove_out_of_pellets_active')({ device }), true);
  device.bridgeSnapshot = () => ({
    state: additional,
    fresh: false,
    stoveConnected: true,
  });
  assert.throws(
    () => listener('stove_out_of_pellets_active')({ device }),
    /indisponible/,
  );
});

void test('warning bits and lid changes stay separate and require known linked observations', async () => {
  const { observe, events, device, listener } = harness();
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
    () => listener('stove_status')({ device, selection: 'lid_closed' }),
    /unavailable/,
  );
});
