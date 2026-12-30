const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { createServer } = require('node:http');
const { createRequire } = require('node:module');
const { setImmediate } = require('node:timers/promises');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const example = require('./fixtures/state-5.4.0.json');
const paro = require('./fixtures/state-5.3.0-paro-v28.json');
const paro52 = require('./fixtures/state-5.2.0-paro-v28.json');
const week = require('./fixtures/schedule.json');

function loadHomeyClass(path, sdk) {
  const filename = require.resolve(path);
  const localRequire = createRequire(filename);
  const module = { exports: {} };
  runInNewContext(
    readFileSync(filename, 'utf8'),
    {
      module,
      globalThis,
      require: (id) => (id === 'homey' ? sdk : localRequire(id)),
    },
    { filename },
  );
  return module.exports;
}

async function mockBridge(t, mac, stateFixture = example, password = '') {
  const state = globalThis.structuredClone(stateFixture);
  const schedule = globalThis.structuredClone(week);
  const requests = [];
  state.device.mac = mac;
  let pending;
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
        ].map(([, key, quoted, bare]) => [key, quoted ?? bare]),
      );
      const md5 = (text) => createHash('md5').update(text).digest('hex');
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
      ['/api/controls', '/api/schedule'].includes(request.url)
    ) {
      request.setEncoding('utf8');
      let text = '';
      for await (const chunk of request) text += chunk;
      const change = JSON.parse(text);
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
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  return {
    state,
    schedule,
    requests,
    address: `127.0.0.1:${server.address().port}`,
    offline: (value) => {
      offline = value;
    },
    setPassword: (value) => {
      password = value;
    },
  };
}

class Device {
  #capabilities = new Map();
  #listeners = new Map();
  #available = true;
  constructor(homey, paired) {
    this.homey = homey;
    this.paired = paired;
    this.paired.store ??= {};
    for (const id of paired.capabilities ?? [])
      this.#capabilities.set(id, null);
  }
  getName() {
    return this.paired.name;
  }
  getData() {
    return this.paired.data;
  }
  getStoreValue(key) {
    return this.paired.store[key];
  }
  async setStoreValue(key, value) {
    this.paired.store[key] = value;
  }
  async unsetStoreValue(key) {
    delete this.paired.store[key];
  }
  getSetting(key) {
    return this.paired.settings?.[key];
  }
  async setSettings(settings) {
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
  getCapabilityValue(id) {
    return this.#capabilities.get(id) ?? null;
  }
  hasCapability(id) {
    return this.#capabilities.has(id);
  }
  async addCapability(id) {
    assert.equal(this.hasCapability(id), false);
    this.#capabilities.set(id, null);
  }
  async setCapabilityValue(id, value) {
    this.#capabilities.set(id, value);
  }
  registerCapabilityListener(id, listener) {
    this.#listeners.set(id, listener);
  }
  triggerCapabilityListener(id, value) {
    return this.#listeners.get(id)(value);
  }
  error(error) {
    throw error;
  }
}

function session() {
  const handlers = new Map();
  return {
    setHandler: (id, fn) => handlers.set(id, fn),
    submit: (address) => handlers.get('address')(address),
  };
}

async function exerciseBridge(t, fixture, password = '') {
  const first = await mockBridge(t, '02:ab:00:00:00:21', fixture, password);
  const second = await mockBridge(t, '02:ab:00:00:00:22');
  const stoves = [];
  const fans = [];
  const events = [];
  const runListeners = new Map();
  const card = (id) => ({
    registerRunListener: (fn) => runListeners.set(id, fn),
    registerArgumentAutocompleteListener() {},
    trigger: async (device, tokens, state) => {
      events.push({ id, device, state });
    },
  });
  const homey = {
    __: (key) => key,
    i18n: { getLanguage: () => 'en' },
    flow: {
      getConditionCard: card,
      getActionCard: card,
      getDeviceTriggerCard: card,
    },
    drivers: {
      getDriver: (id) => ({
        getDevices: () => (id === 'stove' ? stoves : fans),
      }),
    },
  };
  const appClass = loadHomeyClass('../app', { App: class {} });
  const app = new appClass();
  homey.app = app;
  app.homey = homey;
  app.error = (error) => {
    throw error;
  };
  app.onInit();
  t.after(() => app.onUninit());
  const StoveDriver = loadHomeyClass('../drivers/stove/driver', {
    Driver: class {},
  });
  const StoveDevice = loadHomeyClass('../drivers/stove/device', { Device });
  const FanDevice = loadHomeyClass('../drivers/multiair/device', { Device });
  const driver = new StoveDriver();
  driver.homey = homey;
  driver.getDevices = () => stoves;
  const pairing = session();
  driver.onPair(pairing);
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
  const id = stove.getData().id;
  const bridge = app.bridges.get(id);
  await Promise.all(
    stoves.map((device) =>
      app.bridges.get(device.getData().id).coordinator.refresh(),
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
  const repair = session();
  driver.onRepair(repair, stove);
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
  assert.equal(app.bridges.get(id).coordinator, bridge.coordinator);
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
    stove.triggerCapabilityListener('heating_power', 37),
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

  const MultiAirDriver = loadHomeyClass('../drivers/multiair/driver', {
    Driver: class {},
  });
  const multiAirDriver = new MultiAirDriver();
  multiAirDriver.homey = homey;
  multiAirDriver.onInit();
  const setMode = (device, value) =>
    runListeners.get('set_multiair_auto')({ device, value });
  const requestsBeforeInvalidMode = first.requests.length;
  await assert.rejects(setMode(fan, 'invalid'), /invalid_command/);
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
    await runListeners.get('multiair_is')({ device: fan, selection: 'auto' }),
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
  await runListeners.get('set_multiair_speed')({
    device: secondFan,
    value: 60,
  });
  await runListeners.get('set_multiair_trim')({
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
  await runListeners.get('stove_set_schedule_slot')({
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
  await runListeners.get('stove_clear_schedule_slot')({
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
    runListeners.get('stove_status')({ device: stove, selection: 'heating' }),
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
    const current = app.bridges.get(id);
    assert.equal((await current.coordinator.refresh()).stoveConnected, true);
    first.setPassword('');
    await repair.submit({ address: first.address, password: '' });
    assert.equal(
      (await app.bridges.get(id).coordinator.refresh()).stoveConnected,
      true,
    );
    assert.equal(stove.getData().id, id);
  }
  if (fixture.device.version === '6.0.0') {
    assert.equal(stove.getStoreValue('connection'), undefined);
    const changePassword = (candidate) =>
      stove.onSettings({
        changedKeys: ['bridge_password'],
        newSettings: { bridge_password: candidate },
      });
    const oldConnection = app.bridges.get(id);
    first.setPassword('settings fixture password');
    await assert.rejects(oldConnection.coordinator.refresh(), {
      code: 'password_required',
    });
    await assert.rejects(
      changePassword('wrong settings password'),
      /password_required/,
    );
    assert.equal(stove.getSetting('bridge_password'), '');
    assert.equal(app.bridges.get(id).coordinator, oldConnection.coordinator);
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
    assert.equal(app.bridges.get(id).coordinator, oldConnection.coordinator);
    await changePassword('settings fixture password');
    assert.equal(
      stove.getSetting('bridge_password'),
      'settings fixture password',
    );
    assert.equal(
      (await app.bridges.get(id).coordinator.refresh()).stoveConnected,
      true,
    );
    await assert.rejects(changePassword(''), /password_required/);
    first.setPassword('');
    await changePassword('');
    assert.equal(stove.getSetting('bridge_password'), '');
    assert.equal(
      (await app.bridges.get(id).coordinator.refresh()).stoveConnected,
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
  test(`paired stoves, fans, Flow and schedule share state on ${fixture.device.version}`, (t) =>
    exerciseBridge(t, fixture));
}

const firmware6 = {
  ...example,
  device: { ...example.device, version: '6.0.0' },
};
test('firmware 6.0.0 supports the complete unprotected integration', (t) =>
  exerciseBridge(t, firmware6));
test('firmware 6.0.0 shares Digest authentication across stove, fans, schedules and repair', (t) =>
  exerciseBridge(t, firmware6, 'initial fixture password'));
