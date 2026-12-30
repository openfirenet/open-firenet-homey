import assert = require('node:assert/strict');
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { setImmediate } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import { runInNewContext } from 'node:vm';
import example = require('./fixtures/state-5.4.0.json');
import paro = require('./fixtures/state-5.3.0-paro-v28.json');
import paro52 = require('./fixtures/state-5.2.0-paro-v28.json');
import week = require('./fixtures/schedule.json');

import type { BridgeRegistry } from '../lib/bridge-registry';
import type { BridgeSnapshot } from '../lib/bridge-coordinator';

type PairedDevice = {
  name?: string;
  data: { id: string; mac?: string; index?: number };
  store?: Record<string, unknown>;
  settings?: Record<string, unknown>;
  capabilities?: string[];
};
type PairedStove = PairedDevice & {
  settings: Record<string, unknown>;
  store: Record<string, unknown>;
};
type Address = string | { address: string; password: string };
type FlowArguments = {
  device: Device;
  value?: string | number;
  selection?: string;
  day?: string;
  slot?: string;
  start?: string;
  end?: string;
};
type FlowState = { events?: string[] };
type FlowHandler = (args: FlowArguments) => boolean | Promise<boolean>;
interface MockApp {
  homey: object;
  error(error: unknown): never;
  bridges: BridgeRegistry;
  onInit(): void;
  onUninit(): void;
}
interface MockStove extends Device {
  onInit(): Promise<void>;
  onDeleted(): Promise<void>;
  bridgeSnapshot(): BridgeSnapshot;
  onSettings(settings: {
    changedKeys: string[];
    newSettings: Record<string, unknown>;
  }): Promise<void>;
}
interface MockFan extends Device {
  onInit(): Promise<void>;
  onUninit(): void;
}
interface MockStoveDriver {
  homey: object;
  getDevices(): MockStove[];
  onPair(pairing: ReturnType<typeof session<PairedStove>>): Promise<void>;
  onRepair(
    pairing: ReturnType<typeof session<void>>,
    stove: MockStove,
  ): Promise<void>;
}
interface MockFanDriver {
  homey: object;
  onInit(): void;
}

function loadHomeyClass<Args extends unknown[], Instance>(
  path: string,
  sdk: object,
) {
  const filename = require.resolve(path);
  const localRequire = createRequire(filename);
  const module: { exports: unknown } = { exports: {} };
  runInNewContext(
    readFileSync(filename, 'utf8'),
    {
      module,
      globalThis,
      require: (id: string) => (id === 'homey' ? sdk : localRequire(id)),
    },
    { filename },
  );
  assert.equal(typeof module.exports, 'function');
  // The VM substitutes Homey at the module boundary, so the SDK class type cannot describe these instances.
  return module.exports as new (...args: Args) => Instance;
}

type StateFixture = typeof example | typeof paro | typeof paro52;

async function mockBridge(
  t: TestContext,
  mac: string,
  stateFixture: StateFixture = example,
  password = '',
) {
  const state = globalThis.structuredClone(stateFixture);
  const sensors: Omit<typeof state.sensors, 'room_temperature'> & {
    room_temperature: number | null;
  } = state.sensors;
  const schedule = globalThis.structuredClone(week);
  const requests: string[] = [];
  state.device.mac = mac;
  let pending: object | null = null;
  let delayReads = 0;
  let offline = false;
  const server = createServer(async (request, response) => {
    requests.push(`${request.method} ${request.url}`);
    if (offline) {
      request.socket.destroy();
      return;
    }
    if (password && request.url !== '/api/version') {
      const nonce = 'a'.repeat(48);
      const opaque = 'b'.repeat(32);
      const fields = Object.fromEntries(
        [
          ...(request.headers.authorization ?? '').matchAll(
            /(\w+)=(?:"([^"]+)"|([^, ]+))/g,
          ),
        ].flatMap(([, key, quoted, bare]) =>
          key ? [[key, quoted ?? bare]] : [],
        ),
      );
      const md5 = (text: string) =>
        createHash('md5').update(text).digest('hex');
      const hash = md5(`admin:Open Firenet:${password}`);
      const expected = md5(
        `${hash}:${nonce}:${fields.nc}:${fields.cnonce}:auth:${md5(`${request.method}:${request.url}`)}`,
      );
      if (
        fields.response !== expected ||
        fields.nonce !== nonce ||
        fields.opaque !== opaque
      ) {
        response
          .writeHead(401, {
            'Content-Type': 'application/json',
            'WWW-Authenticate': `Digest realm="Open Firenet", qop="auth", algorithm=MD5, nonce="${nonce}", opaque="${opaque}"`,
          })
          .end('{"error":"password_required"}');
        return;
      }
    }
    let body;
    if (request.method === 'GET' && request.url === '/api/state') {
      if (pending && delayReads-- === 0) {
        Object.assign(state.controls, pending);
        pending = null;
      }
      body = state;
    } else if (request.method === 'GET' && request.url === '/api/schedule') {
      body = schedule;
    } else if (
      request.method === 'POST' &&
      ['/api/controls', '/api/schedule'].includes(request.url ?? '')
    ) {
      request.setEncoding('utf8');
      let text = '';
      for await (const chunk of request) text += chunk;
      const change: unknown = JSON.parse(text);
      assert.ok(change && typeof change === 'object');
      if (request.url === '/api/controls') {
        pending = change;
        delayReads = Object.hasOwn(change, 'target_temperature') ? 1 : 0;
      } else Object.assign(schedule.slots, change);
      body = { ok: true };
    } else {
      response.writeHead(404).end();
      return;
    }
    response
      .writeHead(200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  );
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return {
    state: { ...state, sensors },
    schedule,
    requests,
    address: `127.0.0.1:${address.port}`,
    offline: (value: boolean) => {
      offline = value;
    },
    setPassword: (value: string) => {
      password = value;
    },
  };
}

class Device {
  #capabilities = new Map<string, unknown>();
  #listeners = new Map<string, (value: unknown) => unknown>();
  #available = true;
  readonly paired: PairedDevice & { store: Record<string, unknown> };
  constructor(
    readonly homey: object,
    paired: PairedDevice,
  ) {
    this.paired = { ...paired, store: paired.store ?? {} };
    for (const id of paired.capabilities ?? [])
      this.#capabilities.set(id, null);
  }
  getName() {
    return this.paired.name;
  }
  getData() {
    return this.paired.data;
  }
  getStoreValue(key: string) {
    return this.paired.store[key];
  }
  async setStoreValue(key: string, value: unknown) {
    this.paired.store[key] = value;
  }
  async unsetStoreValue(key: string) {
    delete this.paired.store[key];
  }
  getSetting(key: string) {
    return this.paired.settings?.[key];
  }
  async setSettings(settings: Record<string, unknown>) {
    this.paired.settings = { ...this.paired.settings, ...settings };
  }
  getAvailable() {
    return this.#available;
  }
  async setAvailable() {
    this.#available = true;
  }
  async setUnavailable() {
    this.#available = false;
  }
  getCapabilityValue(id: string) {
    return this.#capabilities.get(id) ?? null;
  }
  hasCapability(id: string) {
    return this.#capabilities.has(id);
  }
  async addCapability(id: string) {
    assert.equal(this.hasCapability(id), false);
    this.#capabilities.set(id, null);
  }
  async setCapabilityValue(id: string, value: unknown) {
    this.#capabilities.set(id, value);
  }
  registerCapabilityListener(
    id: string,
    listener: (value: unknown) => unknown,
  ) {
    this.#listeners.set(id, listener);
  }
  triggerCapabilityListener(id: string, value: unknown) {
    const listener = this.#listeners.get(id);
    assert.ok(listener);
    return listener(value);
  }
  error(error: unknown) {
    throw error;
  }
}

function session<Result>() {
  const handlers = new Map<string, (address: Address) => Promise<Result>>();
  return {
    setHandler: (id: string, fn: (address: Address) => Promise<Result>) =>
      handlers.set(id, fn),
    submit: (address: Address) => {
      const handler = handlers.get('address');
      assert.ok(handler);
      return handler(address);
    },
  };
}

async function exerciseBridge(
  t: TestContext,
  fixture: StateFixture,
  password = '',
) {
  const first = await mockBridge(t, '02:ab:00:00:00:21', fixture, password);
  const second = await mockBridge(t, '02:ab:00:00:00:22');
  const stoves: MockStove[] = [];
  const fans: MockFan[] = [];
  const events: { id: string; device: Device; state: FlowState }[] = [];
  const runListeners = new Map<string, FlowHandler>();
  const run = (id: string) => {
    const handler = runListeners.get(id);
    assert.ok(handler);
    return handler;
  };
  const card = (id: string) => ({
    registerRunListener: (fn: FlowHandler) => runListeners.set(id, fn),
    registerArgumentAutocompleteListener() {},
    trigger: async (device: Device, _tokens: object, state: FlowState) => {
      events.push({ id, device, state });
    },
  });
  const appClass = loadHomeyClass<[], MockApp>('../app', { App: class {} });
  const app = new appClass();
  const homey = {
    app,
    __: (key: string) => key,
    i18n: { getLanguage: () => 'en' },
    flow: {
      getConditionCard: card,
      getActionCard: card,
      getDeviceTriggerCard: card,
    },
    drivers: {
      getDriver: (id: string) => ({
        getDevices: () => (id === 'stove' ? stoves : fans),
      }),
    },
  };
  app.homey = homey;
  app.error = (error: unknown) => {
    throw error;
  };
  app.onInit();
  t.after(() => app.onUninit());
  const StoveDriver = loadHomeyClass<[], MockStoveDriver>(
    '../drivers/stove/driver',
    {
      Driver: class {},
    },
  );
  const StoveDevice = loadHomeyClass<[object, PairedDevice], MockStove>(
    '../drivers/stove/device',
    { Device },
  );
  const FanDevice = loadHomeyClass<[object, PairedDevice], MockFan>(
    '../drivers/multiair/device',
    { Device },
  );
  const driver = new StoveDriver();
  driver.homey = homey;
  driver.getDevices = () => stoves;
  const pairing = session<PairedStove>();
  await driver.onPair(pairing);
  if (password) {
    await assert.rejects(pairing.submit(first.address), /password_required/);
    await assert.rejects(
      pairing.submit({
        address: first.address,
        password: 'wrong fixture password',
      }),
      /password_required/,
    );
  }
  for (const target of [first, second]) {
    const paired = await pairing.submit({
      address: target.address,
      password: target === first ? password : '',
    });
    if (target === first && password) {
      assert.equal(paired.settings.bridge_password, password);
      paired.settings.bridge_password = '';
      paired.store.connection = { address: target.address, password };
    }
    assert.equal(paired.data.id, target.state.device.mac);
    const device = new StoveDevice(homey, paired);
    stoves.push(device);
    await device.onInit();
  }
  const [stove, independent] = stoves;
  assert.ok(stove && independent);
  const connection = (id: string) => {
    const value = app.bridges.get(id);
    assert.ok(value);
    return value;
  };
  const id = stove.getData().id;
  const bridge = connection(id);
  await Promise.all(
    stoves.map((device) =>
      connection(device.getData().id).coordinator.refresh(),
    ),
  );
  await setImmediate();
  assert.equal(stove.getCapabilityValue('measure_temperature'), 22.5);
  assert.equal(stove.getAvailable(), true);
  assert.equal(events.length, 0);
  await assert.rejects(
    pairing.submit({ address: first.address, password }),
    /duplicate_bridge/,
  );
  const repair = session<void>();
  await driver.onRepair(repair, stove);
  await assert.rejects(repair.submit(second.address), /identity_mismatch/);
  for (const target of [first, second]) {
    assert.deepEqual([...new Set(target.requests)], ['GET /api/state']);
  }
  Object.assign(first.state.stove, { has_error: true, error_code: 9 });
  await bridge.coordinator.refresh();
  assert.deepEqual(
    events
      .filter(({ id }) => id === 'stove_out_of_pellets')
      .map(({ device }) => device),
    [stove],
  );
  Object.assign(first.state.stove, { has_error: false, error_code: 0 });
  await bridge.coordinator.refresh();
  events.length = 0;

  const fan = new FanDevice(homey, {
    data: { id: `${id}/fan/1`, mac: id, index: 1 },
    capabilities: ['onoff', 'multiair_auto', 'multiair_speed', 'multiair_trim'],
  });
  fans.push(fan);
  await fan.onInit();
  assert.equal(connection(id).coordinator, bridge.coordinator);
  assert.equal(fan.getCapabilityValue('multiair_auto'), true);
  assert.equal(fan.getCapabilityValue('multiair_regulation'), 'auto');
  assert.deepEqual(fan.getData(), { id: `${id}/fan/1`, mac: id, index: 1 });
  const secondFan = new FanDevice(homey, {
    data: { id: `${id}/fan/2`, mac: id, index: 2 },
    capabilities: [
      'onoff',
      'multiair_auto',
      'multiair_speed',
      'multiair_trim',
      'multiair_regulation',
    ],
  });
  fans.push(secondFan);
  await secondFan.onInit();
  assert.equal(secondFan.getCapabilityValue('multiair_speed'), 60);
  await secondFan.triggerCapabilityListener('multiair_speed', 80);
  assert.equal(first.state.controls.convection_fan2_level, 4);
  assert.equal(first.state.controls.convection_fan1_level, 0);
  const reads = first.requests.length;
  assert.equal(stove.bridgeSnapshot().fresh, true);
  assert.equal(first.requests.length, reads);
  await assert.rejects(
    async () => stove.triggerCapabilityListener('heating_power', 37),
    /invalid_command/,
  );
  await stove.triggerCapabilityListener('target_temperature', 22);
  await setImmediate();
  assert.equal(stove.getCapabilityValue('target_temperature'), 22);
  assert.equal(independent.getCapabilityValue('target_temperature'), 21);
  assert.equal(
    first.requests.filter((path) => path === 'POST /api/controls').length,
    2,
  );
  await fan.triggerCapabilityListener('multiair_trim', 10);
  await setImmediate();
  assert.equal(fan.getCapabilityValue('multiair_trim'), 10);
  assert.equal(first.state.controls.convection_fan1_area, 10);
  assert.equal(second.state.controls.convection_fan1_area, 5);

  const MultiAirDriver = loadHomeyClass<[], MockFanDriver>(
    '../drivers/multiair/driver',
    {
      Driver: class {},
    },
  );
  const multiAirDriver = new MultiAirDriver();
  multiAirDriver.homey = homey;
  multiAirDriver.onInit();
  const setMode = (device: Device, value: string) =>
    run('set_multiair_auto')({ device, value });
  const requestsBeforeInvalidMode = first.requests.length;
  await assert.rejects(async () => setMode(fan, 'invalid'), /invalid_command/);
  assert.equal(first.requests.length, requestsBeforeInvalidMode);
  await setMode(fan, 'manual');
  assert.equal(first.state.controls.convection_fan1_level, 1);
  for (const level of [1, 2, 3, 4, 5]) {
    await fan.triggerCapabilityListener('multiair_regulation', String(level));
    assert.equal(first.state.controls.convection_fan1_level, level);
  }
  await fan.triggerCapabilityListener('multiair_regulation', 'auto');
  await setImmediate();
  assert.equal(first.state.controls.convection_fan1_level, 0);
  assert.equal(fan.getCapabilityValue('multiair_regulation'), 'auto');
  assert.equal(fan.getCapabilityValue('multiair_speed'), null);
  await setMode(fan, 'manual');
  await setImmediate();
  assert.equal(fan.getCapabilityValue('multiair_regulation'), '5');

  first.state.controls.convection_fan1_level = 2;
  await bridge.coordinator.refresh();
  await setImmediate();
  first.state.controls.convection_fan1_level = 0;
  await bridge.coordinator.refresh();
  await setImmediate();
  assert.equal(fan.getCapabilityValue('multiair_regulation'), 'auto');
  assert.equal(
    await run('multiair_is')({ device: fan, selection: 'auto' }),
    true,
  );
  fan.onUninit();
  await fan.onInit();
  await setMode(fan, 'manual');
  await setImmediate();
  assert.equal(fan.getCapabilityValue('multiair_regulation'), '2');
  await setMode(secondFan, 'auto');
  await setImmediate();
  assert.equal(secondFan.getCapabilityValue('multiair_regulation'), 'auto');
  await run('set_multiair_speed')({
    device: secondFan,
    value: 60,
  });
  await run('set_multiair_trim')({
    device: secondFan,
    value: -15,
  });
  assert.equal(first.state.controls.convection_fan2_level, 3);
  assert.equal(first.state.controls.convection_fan1_level, 2);
  assert.equal(first.state.controls.convection_fan1_active, true);
  assert.equal(first.state.controls.convection_fan2_active, false);
  assert.equal(first.state.controls.convection_fan1_area, 10);
  assert.equal(first.state.controls.convection_fan2_area, -15);

  const activation = first.state.controls.heating_times_active;
  const beforeEdit = first.requests.length;
  await run('stove_set_schedule_slot')({
    device: stove,
    day: 'weekend',
    slot: '2',
    start: '18:00',
    end: '24:00',
  });
  assert.equal(first.schedule.slots.heatTimeSat2, 18002400);
  assert.equal(first.schedule.slots.heatTimeSun2, 18002400);
  assert.equal(first.schedule.slots.heatTimeMon2, week.slots.heatTimeMon2);
  assert.deepEqual(
    first.requests
      .slice(beforeEdit)
      .filter((path) => path.endsWith('/api/schedule')),
    ['GET /api/schedule', 'POST /api/schedule', 'GET /api/schedule'],
  );
  await run('stove_clear_schedule_slot')({
    device: stove,
    day: 'Sat',
    slot: '2',
  });
  assert.equal(first.schedule.slots.heatTimeSat2, 0);
  assert.equal(first.schedule.slots.heatTimeSun2, 18002400);
  assert.equal(first.state.controls.heating_times_active, activation);
  first.state.stove.state = 'heating';
  await bridge.coordinator.refresh();
  assert.ok(
    events.some(({ state }) => state.events?.includes('heating_started')),
  );
  assert.equal(
    run('stove_status')({ device: stove, selection: 'heating' }),
    true,
  );

  first.offline(true);
  await assert.rejects(bridge.coordinator.refresh(), {
    code: 'network_failure',
  });
  await setImmediate();
  assert.equal(stove.getAvailable(), false);
  assert.equal(stove.bridgeSnapshot().fresh, false);
  assert.equal(stove.getCapabilityValue('bridge_reachable'), false);
  assert.equal(independent.getAvailable(), true);
  first.offline(false);
  first.state.device.connected = false;
  await bridge.coordinator.refresh();
  await setImmediate();
  assert.equal(stove.getCapabilityValue('bridge_reachable'), true);
  assert.equal(stove.getCapabilityValue('stove_connected'), false);
  assert.equal(stove.getAvailable(), false);
  first.state.device.connected = true;
  first.state.sensors.room_temperature = null;
  const alertsBeforeRecovery = events.filter(
    ({ id }) => id === 'stove_error_detected',
  ).length;
  Object.assign(first.state.stove, { has_error: true, error_code: 1 });
  await bridge.coordinator.refresh();
  await setImmediate();
  assert.equal(stove.getCapabilityValue('measure_temperature'), null);
  assert.equal(
    events.filter(({ id }) => id === 'stove_error_detected').length,
    alertsBeforeRecovery,
  );
  if (password) {
    first.setPassword('rotated fixture password');
    await assert.rejects(
      repair.submit({ address: first.address, password }),
      /password_required/,
    );
    await repair.submit({
      address: first.address,
      password: 'rotated fixture password',
    });
    const current = connection(id);
    assert.equal((await current.coordinator.refresh()).stoveConnected, true);
    first.setPassword('');
    await repair.submit({ address: first.address, password: '' });
    assert.equal(
      (await connection(id).coordinator.refresh()).stoveConnected,
      true,
    );
    assert.equal(stove.getData().id, id);
  }
  if (fixture.device.version === '6.0.0') {
    assert.equal(stove.getStoreValue('connection'), undefined);
    const changePassword = (candidate: string) =>
      stove.onSettings({
        changedKeys: ['bridge_password'],
        newSettings: { bridge_password: candidate },
      });
    const oldConnection = connection(id);
    first.setPassword('settings fixture password');
    await assert.rejects(oldConnection.coordinator.refresh(), {
      code: 'password_required',
    });
    await assert.rejects(
      changePassword('wrong settings password'),
      /password_required/,
    );
    assert.equal(stove.getSetting('bridge_password'), '');
    assert.equal(connection(id).coordinator, oldConnection.coordinator);
    const setSettings = stove.setSettings;
    stove.setSettings = async () => {
      throw new Error('Synthetic persistence failure');
    };
    await assert.rejects(
      changePassword('settings fixture password'),
      /errors.connection/,
    );
    stove.setSettings = setSettings;
    assert.equal(stove.getSetting('bridge_password'), '');
    assert.equal(connection(id).coordinator, oldConnection.coordinator);
    await changePassword('settings fixture password');
    assert.equal(
      stove.getSetting('bridge_password'),
      'settings fixture password',
    );
    assert.equal(
      (await connection(id).coordinator.refresh()).stoveConnected,
      true,
    );
    await assert.rejects(changePassword(''), /password_required/);
    first.setPassword('');
    await changePassword('');
    assert.equal(stove.getSetting('bridge_password'), '');
    assert.equal(
      (await connection(id).coordinator.refresh()).stoveConnected,
      true,
    );
  }

  await stove.onDeleted();
  assert.equal(app.bridges.get(id), undefined);
  assert.equal(fan.getAvailable(), false);
  app.onUninit();
  assert.equal(app.bridges.get(second.state.device.mac), undefined);
}

for (const fixture of [example, paro, paro52]) {
  void test(`paired stoves, fans, Flow and schedule share state on ${fixture.device.version}`, (t) =>
    exerciseBridge(t, fixture));
}

const firmware6 = {
  ...example,
  device: { ...example.device, version: '6.0.0' },
};
void test('firmware 6.0.0 supports the complete unprotected integration', (t) =>
  exerciseBridge(t, firmware6));
void test('firmware 6.0.0 shares Digest authentication across stove, fans, schedules and repair', (t) =>
  exerciseBridge(t, firmware6, 'initial fixture password'));
