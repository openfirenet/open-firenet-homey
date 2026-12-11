const assert = require('node:assert/strict');
const { setImmediate } = require('node:timers/promises');
const { test } = require('node:test');
const { BridgeCoordinator } = require('../lib/bridge-coordinator');
const { OpenFirenetError } = require('../lib/open-firenet-client');
const state = require('./fixtures/state-5.4.0.json');

const OFFLINE = new OpenFirenetError('network_failure', 'Network unavailable.');

function setup(t, transport = async () => state, options = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  const fetchState = t.mock.fn(transport);
  const coordinator = new BridgeCoordinator(
    { fetchState },
    { random: () => 0, ...options },
  );
  t.after(() => coordinator.dispose());
  return { coordinator, fetchState };
}

test('polls from completion and coalesces concurrent requests', async (t) => {
  const first = Promise.withResolvers();
  const { coordinator, fetchState } = setup(t, () => first.promise);
  coordinator.start();
  coordinator.start();
  const pending = coordinator.refresh();
  assert.equal(coordinator.refresh(), pending);
  await setImmediate();
  t.mock.timers.tick(8000);
  assert.equal(fetchState.mock.callCount(), 1);
  first.resolve(state);
  const snapshot = await pending;
  assert.equal(snapshot.observedAt, 8000);
  assert.equal(snapshot.fresh, true);
  assert.ok(Object.isFrozen(snapshot.state.controls));
  t.mock.timers.tick(1999);
  await setImmediate();
  assert.equal(fetchState.mock.callCount(), 1);
  t.mock.timers.tick(1);
  await setImmediate();
  assert.equal(fetchState.mock.callCount(), 2);
});

test('publishes changes to multiple subscribers and distinguishes initial state from transitions', async (t) => {
  let reading = state;
  const { coordinator } = setup(t, async () => reading);
  const first = t.mock.fn();
  const second = t.mock.fn();
  const unsubscribe = coordinator.subscribe(first);
  coordinator.subscribe(second);
  await coordinator.refresh();
  assert.equal(first.mock.calls[0].arguments[1].previousLinkedState, null);
  t.mock.timers.tick(5);
  await coordinator.refresh();
  assert.equal(coordinator.snapshot.observedAt, 5);
  assert.equal(first.mock.callCount(), 1);
  assert.equal(second.mock.callCount(), 1);

  unsubscribe();
  reading = {
    ...state,
    controls: { ...state.controls, on: !state.controls.on },
  };
  await coordinator.refresh();
  assert.equal(first.mock.callCount(), 1);
  const [snapshot, event] = second.mock.calls[1].arguments;
  assert.equal(snapshot.state.controls.requestedOn, !state.controls.on);
  assert.equal(
    event.previousLinkedState.controls.requestedOn,
    state.controls.on,
  );
});

test('backs off with jitter, keeps stale readings, and resets polling on recovery', async (t) => {
  let offline = false;
  const { coordinator, fetchState } = setup(
    t,
    async () => {
      if (offline) throw OFFLINE;
      return state;
    },
    { random: () => 1 },
  );
  const listener = t.mock.fn();
  coordinator.subscribe(listener);
  coordinator.start();
  const first = (await coordinator.refresh()).state;
  offline = true;
  t.mock.timers.tick(2000);
  await setImmediate();
  assert.equal(coordinator.snapshot.state, first);
  assert.equal(coordinator.snapshot.fresh, false);
  assert.equal(coordinator.snapshot.bridgeReachable, false);
  assert.equal(coordinator.snapshot.stoveConnected, null);
  assert.equal(
    listener.mock.calls[1].arguments[1].bridgeReachabilityChange,
    false,
  );
  t.mock.timers.tick(4999);
  await setImmediate();
  assert.equal(fetchState.mock.callCount(), 2);
  t.mock.timers.tick(1);
  await setImmediate();
  assert.equal(fetchState.mock.callCount(), 3);
  offline = false;
  t.mock.timers.tick(10000);
  await setImmediate();
  assert.equal(fetchState.mock.callCount(), 4);
  const recovery = listener.mock.calls[2].arguments[1];
  assert.equal(recovery.bridgeReachabilityChange, true);
  assert.equal(recovery.previousLinkedState, null);
  t.mock.timers.tick(2000);
  await setImmediate();
  assert.equal(fetchState.mock.callCount(), 5);
});

test('delivers cached state to a late subscriber without polling or generating transitions', async (t) => {
  const { coordinator, fetchState } = setup(t);
  const current = await coordinator.refresh();
  const listener = t.mock.fn();
  coordinator.subscribe(listener);
  assert.deepEqual(listener.mock.calls[0].arguments, [
    current,
    {
      previousLinkedState: null,
      bridgeReachabilityChange: null,
      stoveConnectionChange: null,
    },
  ]);
  assert.equal(fetchState.mock.callCount(), 1);
  await coordinator.refresh();
  assert.equal(listener.mock.callCount(), 1);
});

test('expires stale observations while a new request is pending', async (t) => {
  const stalled = Promise.withResolvers();
  let transport = Promise.resolve(state);
  const { coordinator } = setup(t, () => transport);
  const listener = t.mock.fn();
  coordinator.subscribe(listener);
  await coordinator.refresh();
  transport = stalled.promise;
  const pending = coordinator.refresh();
  t.mock.timers.tick(10000);
  assert.equal(coordinator.snapshot.fresh, false);
  assert.equal(coordinator.snapshot.bridgeReachable, true);
  assert.equal(listener.mock.calls[1].arguments[0].fresh, false);
  stalled.resolve(state);
  await pending;
  assert.equal(listener.mock.calls[2].arguments[1].previousLinkedState, null);
});

test('distinguishes an unknown stove link from an observed disconnection', async (t) => {
  let connected = true;
  const { coordinator } = setup(t, async () => ({
    ...state,
    device: { ...state.device, connected },
    version_ack: null,
  }));
  const listener = t.mock.fn();
  coordinator.subscribe(listener);
  await coordinator.refresh();
  connected = false;
  await coordinator.refresh();
  const [snapshot, event] = listener.mock.calls[1].arguments;
  assert.equal(snapshot.bridgeReachable, true);
  assert.equal(snapshot.stoveConnected, false);
  assert.equal(snapshot.state.telemetry.roomTemperatureC, null);
  assert.equal(event.stoveConnectionChange, false);
  connected = true;
  await coordinator.refresh();
  assert.equal(listener.mock.calls[2].arguments[1].stoveConnectionChange, true);
  assert.equal(listener.mock.calls[2].arguments[1].previousLinkedState, null);
  connected = null;
  await coordinator.refresh();
  assert.equal(coordinator.snapshot.stoveConnected, null);
  assert.equal(listener.mock.calls[3].arguments[1].stoveConnectionChange, null);
});

test('aborts stop and disposal, and ignores late responses even after restarting', async (t) => {
  const first = Promise.withResolvers();
  const last = Promise.withResolvers();
  let response = first.promise;
  const { coordinator, fetchState } = setup(t, () => response);
  coordinator.start();
  const pending = coordinator.refresh();
  const cancelled = assert.rejects(pending, { code: 'cancelled' });
  await setImmediate();
  coordinator.stop();
  assert.equal(fetchState.mock.calls[0].arguments[0].signal.aborted, true);
  coordinator.start();
  const restart = coordinator.refresh();
  assert.equal(fetchState.mock.callCount(), 1);
  response = Promise.resolve(state);
  first.resolve({ ...state, controls: {} });
  await cancelled;
  await restart;
  assert.equal(
    coordinator.snapshot.state.controls.requestedOn,
    state.controls.on,
  );

  response = last.promise;
  const final = coordinator.refresh();
  const finalCancelled = assert.rejects(final, { code: 'cancelled' });
  await setImmediate();
  coordinator.dispose();
  assert.equal(fetchState.mock.calls[2].arguments[0].signal.aborted, true);
  last.resolve(state);
  await finalCancelled;
  await assert.rejects(coordinator.refresh(), { code: 'cancelled' });
  t.mock.timers.tick(60000);
  assert.equal(fetchState.mock.callCount(), 3);
});

test('stopping rejects a refresh that was waiting for an exclusive request', async (t) => {
  const { coordinator, fetchState } = setup(t);
  const release = Promise.withResolvers();
  const writing = coordinator.write(() => release.promise);
  const refresh = assert.rejects(coordinator.refresh(), { code: 'cancelled' });
  const cancelledWrite = assert.rejects(writing, { code: 'cancelled' });
  coordinator.stop();
  release.resolve();
  await Promise.all([refresh, cancelledWrite]);
  assert.equal(fetchState.mock.callCount(), 0);
});

test('rejects mismatched identity and keeps independent bridges isolated', async (t) => {
  const { coordinator } = setup(t, async () => state, {
    expectedMac: '02:ab:00:00:00:99',
  });
  const other = new BridgeCoordinator({ fetchState: async () => state });
  t.after(() => other.dispose());
  const [failed, healthy] = await Promise.allSettled([
    coordinator.refresh(),
    other.refresh(),
  ]);
  assert.equal(failed.reason.code, 'identity_mismatch');
  assert.equal(coordinator.snapshot.state, null);
  assert.equal(healthy.value.state.bridge.mac, '02:ab:00:00:00:21');
});

test('supports updated polling intervals and reports unexpected subscriber errors', async (t) => {
  const reportError = t.mock.fn();
  const { coordinator, fetchState } = setup(t, undefined, { reportError });
  const error = new Error('Unexpected subscriber failure');
  coordinator.subscribe(async () => {
    throw error;
  });
  coordinator.start();
  await coordinator.refresh();
  await setImmediate();
  assert.equal(reportError.mock.calls[0].arguments[0], error);
  assert.throws(() => coordinator.setPollInterval(999), RangeError);
  coordinator.setPollInterval(3000);
  t.mock.timers.tick(2999);
  assert.equal(fetchState.mock.callCount(), 1);
  t.mock.timers.tick(1);
  await setImmediate();
  assert.equal(fetchState.mock.callCount(), 2);
});
