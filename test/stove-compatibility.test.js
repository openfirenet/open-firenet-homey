const assert = require('node:assert/strict');
const { test } = require('node:test');
const { normalizeState } = require('../lib/normalize-state');
const { writeAvailability } = require('../lib/stove-compatibility');
const { supportsMultiAir } = require('../lib/multiair');
const { BridgeCommands } = require('../lib/bridge-commands');
const { BridgeCoordinator } = require('../lib/bridge-coordinator');
const { OpenFirenetError } = require('../lib/open-firenet-error');
const paro = require('./fixtures/state-5.3.0-paro-v28.json');
const domo = require('./fixtures/state-5.4.0.json');

test('identifies a 5.3 PARO with V28 text controls and combination-stove telemetry', () => {
  const state = normalizeState(paro);
  assert.equal(state.stove.numericLink, false);
  assert.equal(state.stove.modelId, 17);
  assert.equal(state.stove.modelName, 'PARO');
  assert.equal(state.stove.operatingState, 'splitlog');
  assert.equal(state.telemetry.splitLogOperatingMinutes, 720);
  assert.equal(state.telemetry.ignitionCount, paro.raw_sensors.ignitionCount);
  assert.equal(state.controls.thermostatPowerLevel, null);
  for (const feature of [
    'on',
    'mode',
    'target_temperature',
    'power_percent',
    'schedule',
    'heating_times_active',
    'multiair',
    'setback_temperature',
    'frost_protection_active',
    'frost_protection_temperature',
    'room_temperature_offset',
    'eco_mode',
  ]) {
    assert.equal(writeAvailability(state, feature), 'supported', feature);
  }
  assert.equal(supportsMultiAir(state), true);
  assert.equal(
    writeAvailability(state, 'thermostat_power_level'),
    'unsupported',
  );
  assert.equal(
    writeAvailability(state, 'bake_target_temperature'),
    'unsupported',
  );
});

test('distinguishes unsynchronized controls, missing profile and unsupported features', () => {
  const short = normalizeState({
    ...paro,
    controls_pos: paro.controls_pos.slice(0, 5),
  });
  assert.equal(writeAvailability(short, 'on'), 'supported');
  assert.equal(writeAvailability(short, 'multiair'), 'unavailable');
  assert.equal(writeAvailability(short, 'schedule'), 'unavailable');
  const empty = normalizeState({ ...paro, controls_pos: [] });
  assert.equal(writeAvailability(empty, 'on'), 'unavailable');
  const unknown = normalizeState({
    ...paro,
    device: { ...paro.device, version: '5.5.0' },
  });
  assert.equal(writeAvailability(unknown, 'on'), 'unknown');
  const bare = normalizeState({ ...paro, schedule_slots_per_day: null });
  assert.equal(writeAvailability(bare, 'on'), 'unknown');
});

test('retains legacy, numeric and V3 behavior and gates the thermostat field by firmware', () => {
  const state = normalizeState(domo);
  assert.equal(
    writeAvailability(state, 'bake_target_temperature'),
    'supported',
  );
  assert.equal(writeAvailability(state, 'thermostat_power_level'), 'supported');
  state.stove.versionProfile = 'V1';
  state.stove.mainboardVersion = '2.27';
  assert.equal(writeAvailability(state, 'mode'), 'supported');
  assert.equal(writeAvailability(state, 'multiair'), 'unsupported');
  state.stove.numericLink = true;
  state.stove.mainboardVersion = '2.25';
  assert.equal(writeAvailability(state, 'schedule'), 'supported');
  assert.equal(writeAvailability(state, 'thermostat_power_level'), 'supported');
  assert.equal(writeAvailability(state, 'eco_mode'), 'unsupported');
  const numeric53 = normalizeState({
    ...paro,
    schedule_slots_per_day: 1,
    version_frame: '?',
    stove: { ...paro.stove, mainboard_version: '2.25' },
  });
  assert.equal(numeric53.stove.numericLink, true);
  assert.equal(writeAvailability(numeric53, 'schedule'), 'supported');
  assert.equal(
    writeAvailability(numeric53, 'thermostat_power_level'),
    'unsupported',
  );
});

test('requires a complete V28 frame for extended writes and respects the bridge sync refusal', async (t) => {
  let raw = { ...paro, controls_pos: paro.controls_pos.slice(0, 5) };
  const mac = paro.device.mac.toLowerCase();
  const client = {
    fetchState: async () => raw,
    postControls: t.mock.fn(async () => {
      throw new OpenFirenetError('stove_not_ready', 'Not synchronized.');
    }),
  };
  const coordinator = new BridgeCoordinator(client, { expectedMac: mac });
  const commands = new BridgeCommands(client, coordinator, mac);
  t.after(() => {
    commands.dispose();
    coordinator.dispose();
  });
  await assert.rejects(commands.execute({ room_temperature_offset: 0 }), {
    code: 'stove_not_ready',
  });
  assert.equal(client.postControls.mock.callCount(), 0);
  raw = paro;
  await assert.rejects(commands.execute({ thermostat_power_level: 2 }), {
    code: 'unsupported_command',
  });
  raw = { ...paro, controls: { ...paro.controls, eco_mode_possible: false } };
  await assert.rejects(commands.execute({ eco_mode: true }), {
    code: 'stove_not_ready',
  });
  assert.equal(client.postControls.mock.callCount(), 0);
  raw = paro;
  await assert.rejects(commands.execute({ mode: 'manual' }), {
    code: 'stove_not_ready',
  });
  assert.equal(client.postControls.mock.callCount(), 1);
});
