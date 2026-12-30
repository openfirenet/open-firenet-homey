import assert = require('node:assert/strict');
import { test } from 'node:test';
import {
  observationEvents,
  crosses,
  triggerStoveFlows,
} from '../drivers/stove/flows';
import { normalizeState } from '../lib/normalize-state';
import type { BridgeSnapshot } from '../lib/bridge-coordinator';
import fixture = require('./fixtures/state-5.4.0.json');

function snapshot(state: BridgeSnapshot['state']): BridgeSnapshot {
  return {
    state,
    observedAt: 0,
    validUntil: 2000,
    fresh: true,
    bridgeReachable: true,
    stoveConnected: true,
    errorCode: null,
  };
}

void test('startup and recovery avoid heating transitions from last-known state', () => {
  const state = normalizeState(fixture);
  const baseline = {
    previousLinkedState: null,
    bridgeReachabilityChange: null,
    stoveConnectionChange: null,
  };
  assert.deepEqual(observationEvents(snapshot(state), baseline).events, []);
  assert.deepEqual(
    observationEvents(snapshot(state), {
      ...baseline,
      bridgeReachabilityChange: true,
    }).events,
    ['bridge_restored'],
  );
});

void test('requested power, combustion and heating produce distinct observed events', () => {
  const before = normalizeState(fixture);
  const after = normalizeState({
    ...fixture,
    controls: { ...fixture.controls, on: true },
    stove: { ...fixture.stove, state: 'heating' },
  });
  assert.deepEqual(
    observationEvents(snapshot(after), {
      previousLinkedState: before,
      bridgeReachabilityChange: null,
      stoveConnectionChange: null,
    }).events,
    ['requested', 'state', 'turned_on', 'heating_started'],
  );
});

void test('threshold cards detect only a crossing from a known value', () => {
  assert.ok(crosses(19, 20, 'above', 20));
  assert.ok(crosses(21, 20, 'below', 20));
  assert.equal(crosses(21, 22, 'above', 20), false);
  assert.equal(crosses(null, 20, 'above', 20), false);
  assert.equal(crosses(19, 20, 'invalid', 20), false);
});

void test('operating state Flow tokens fall back to English for an unsupported language', async () => {
  const before = normalizeState(fixture);
  const state = normalizeState({
    ...fixture,
    stove: { ...fixture.stove, state: 'heating' },
  });
  for (const [language, expected] of [
    ['fr', 'Chauffage'],
    ['de', 'Heating'],
  ]) {
    const tokens: string[] = [];
    const device = {
      homey: {
        i18n: { getLanguage: () => language },
        flow: {
          getDeviceTriggerCard: (id: string) => ({
            trigger: (_device: object, values: { operating_state: string }) => {
              if (id === 'stove_enters_state')
                tokens.push(values.operating_state);
            },
          }),
        },
      },
    };
    await Reflect.apply(triggerStoveFlows, undefined, [
      device,
      snapshot(state),
      {
        previousLinkedState: before,
        bridgeReachabilityChange: null,
        stoveConnectionChange: null,
      },
    ]);
    assert.deepEqual(tokens, [expected]);
  }
});
