import assert = require('node:assert/strict');
import { test } from 'node:test';
import { BridgeRegistry } from '../lib/bridge-registry';
import fixture = require('./fixtures/state-5.4.0.json');

const MAC = '02:ab:00:00:00:21';

const unused = async (): Promise<never> => {
  throw new Error('Unexpected command request');
};
const commandEndpoints = {
  fetchSchedule: unused,
  postControls: unused,
  postSchedule: unused,
};

void test('registry disposal cancels an in-flight pairing verification', async () => {
  const registry = new BridgeRegistry({
    createClient: () => ({
      ...commandEndpoints,
      fetchState: ({ signal } = {}) =>
        new Promise<never>((_resolve, reject) => {
          assert.ok(signal);
          signal.addEventListener('abort', () => reject(signal.reason), {
            once: true,
          });
        }),
    }),
  });
  const verification = registry.verify('stove.local');
  registry.dispose();
  await assert.rejects(verification, { code: 'cancelled' });
  await assert.rejects(registry.verify('stove.local'), { code: 'cancelled' });
});

void test('shares a bridge until the final subscriber detaches', async (t) => {
  const fetchState = t.mock.fn(async () => fixture);
  const registry = new BridgeRegistry({
    createClient: () => ({ ...commandEndpoints, fetchState }),
  });
  t.after(() => registry.dispose());
  const options = { address: 'stove.local', interval: 2000 };
  const detachFirst = registry.attach(MAC, options, () => {});
  const bridge = registry.get(MAC);
  assert.ok(bridge);
  const detachSecond = registry.attach(MAC, options, () => {});
  assert.equal(registry.get(MAC)?.commands, bridge.commands);
  await bridge.coordinator.refresh();
  assert.equal(fetchState.mock.callCount(), 1);
  detachFirst();
  assert.equal(registry.get(MAC)?.coordinator, bridge.coordinator);
  detachSecond();
  assert.equal(registry.get(MAC), undefined);
  await assert.rejects(bridge.coordinator.refresh(), { code: 'cancelled' });
});

void test('repairs only the verified bridge and keeps subscribers attached', async (t) => {
  const registry = new BridgeRegistry({
    createClient: (address) => ({
      ...commandEndpoints,
      fetchState: async () => ({
        ...fixture,
        device: {
          ...fixture.device,
          mac: address === 'wrong.local' ? '02:ab:00:00:00:99' : MAC,
        },
      }),
    }),
  });
  t.after(() => registry.dispose());
  const listener = t.mock.fn();
  const persist = t.mock.fn(async (address: string) => {
    assert.equal(address, 'new.local');
  });
  registry.attach(MAC, { address: 'old.local' }, listener);
  const old = registry.get(MAC)?.coordinator;
  assert.ok(old);
  await old.refresh();
  await assert.rejects(registry.repair(MAC, 'wrong.local', { persist }), {
    code: 'identity_mismatch',
  });
  assert.equal(persist.mock.callCount(), 0);
  assert.equal(registry.get(MAC)?.coordinator, old);
  await registry.repair(MAC, 'new.local', { persist });
  const replacement = registry.get(MAC)?.coordinator;
  assert.ok(replacement);
  assert.notEqual(replacement, old);
  await replacement.refresh();
  await assert.rejects(old.refresh(), { code: 'cancelled' });
  assert.equal(listener.mock.callCount(), 2);
  assert.deepEqual(persist.mock.calls[0]?.arguments, ['new.local']);
});
