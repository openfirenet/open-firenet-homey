import assert = require('node:assert/strict');
import { test } from 'node:test';
import { normalizeState } from '../lib/normalize-state';
import { writeAvailability } from '../lib/stove-compatibility';
import { supportsMultiAir } from '../lib/multiair';
import { BridgeCommands } from '../lib/bridge-commands';
import { BridgeCoordinator } from '../lib/bridge-coordinator';
import { OpenFirenetError } from '../lib/open-firenet-error';
import paro = require('./fixtures/state-5.3.0-paro-v28.json');
import paro52 = require('./fixtures/state-5.2.0-paro-v28.json');
import domo = require('./fixtures/state-5.4.0.json');

const unexpectedRequest = async (): Promise<never> => {
  throw new Error('Unexpected command request');
};
void test('identifies a 5.3 PARO with V28 text controls and combination-stove telemetry', () => {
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

void test('distinguishes unsynchronized controls, missing profile and unsupported features', () => {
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

void test('retains legacy, numeric and V3 behavior and gates the thermostat field by firmware', () => {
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

void test('requires a complete V28 frame for extended writes and respects the bridge sync refusal', async (t) => {
  let raw = { ...paro, controls_pos: paro.controls_pos.slice(0, 5) };
  const mac = paro.device.mac.toLowerCase();
  const client = {
    fetchState: async () => raw,
    postControls: t.mock.fn(async () => {
      throw new OpenFirenetError('stove_not_ready', 'Not synchronized.');
    }),
  };
  const coordinator = new BridgeCoordinator(client, { expectedMac: mac });
  const commands = new BridgeCommands(
    {
      ...client,
      fetchSchedule: unexpectedRequest,
      postSchedule: unexpectedRequest,
    },
    coordinator,
    mac,
  );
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

void test('recognizes one-slot numeric and two-slot text links on the exact reviewed releases', () => {
  for (const version of ['5.0.0', '5.1.0', '5.2.0']) {
    const device = { ...paro52.device, version };
    const text = normalizeState({ ...paro52, device });
    const numeric = normalizeState({
      ...paro52,
      device,
      version_frame: '?',
      schedule_slots_per_day: 1,
      stove: { ...paro52.stove, mainboard_version: '2.25' },
    });
    assert.equal(text.stove.numericLink, false, version);
    assert.equal(text.stove.scheduleSlotsPerDay, 2, version);
    assert.equal(supportsMultiAir(text), true, version);
    assert.equal(writeAvailability(text, 'schedule'), 'supported', version);
    assert.equal(numeric.stove.numericLink, true, version);
    assert.equal(numeric.stove.scheduleSlotsPerDay, 1, version);
    assert.equal(writeAvailability(numeric, 'schedule'), 'supported', version);
    assert.equal(writeAvailability(numeric, 'multiair'), 'unsupported');
    assert.equal(
      writeAvailability(numeric, 'thermostat_power_level'),
      'unsupported',
    );
  }
});

void test('recognized bridge firmware still needs a valid link flag or verified capacity', () => {
  for (const raw of [
    { ...paro52, schedule_slots_per_day: undefined },
    { ...paro52, schedule_slots_per_day: '2' },
    { ...paro52, schedule_slots_per_day: 3 },
    { ...paro52, numeric_link: null },
    { ...paro52, device: { ...paro52.device, version: '5.4.0' } },
  ]) {
    const state = normalizeState(raw);
    assert.equal(state.stove.numericLink, null);
    assert.equal(writeAvailability(state, 'on'), 'unknown');
  }
  const disconnected = normalizeState({
    ...paro52,
    device: { ...paro52.device, connected: false },
  });
  assert.equal(disconnected.stove.numericLink, null);
  assert.equal(writeAvailability(disconnected, 'on'), 'unavailable');
});

void test('read-only fallback preserves compatible state and blocks all writes outside the reviewed releases', async (t) => {
  let raw = paro52;
  const mac = paro52.device.mac.toLowerCase();
  const client = {
    fetchState: async () => raw,
    fetchSchedule: t.mock.fn(unexpectedRequest),
    postControls: t.mock.fn(unexpectedRequest),
    postSchedule: t.mock.fn(unexpectedRequest),
  };
  const coordinator = new BridgeCoordinator(client, { expectedMac: mac });
  const commands = new BridgeCommands(client, coordinator, mac);
  t.after(() => {
    commands.dispose();
    coordinator.dispose();
  });
  for (const version of ['4.9.1', '5.2.1', '5.4.1', '6.0.0-rc.1', 'invalid']) {
    raw = {
      ...paro52,
      device: { ...paro52.device, version },
      ...(version !== '4.9.1' && { numeric_link: false }),
    };
    const snapshot = await coordinator.refresh();
    assert.equal(snapshot.state?.telemetry.roomTemperatureC, 22.5);
    assert.equal(snapshot.stoveConnected, true);
    await assert.rejects(commands.execute({ mode: 'manual' }), {
      code: 'unsupported_command',
    });
    await assert.rejects(
      commands.execute({ heatTimeMon1: 6300800 }, { schedule: true }),
      { code: 'unsupported_command' },
    );
  }
  assert.equal(client.postControls.mock.callCount(), 0);
  assert.equal(client.fetchSchedule.mock.callCount(), 0);
  assert.equal(client.postSchedule.mock.callCount(), 0);
});

void test('allows the 6.0 link contract and newer stable versions with a known mainboard', () => {
  for (const version of ['6.0.0', '6.0.1', '6.10.0', '10.0.0']) {
    const raw = { ...domo, device: { ...domo.device, version } };
    assert.equal(writeAvailability(normalizeState(raw), 'mode'), 'supported');
    assert.equal(
      writeAvailability(normalizeState({ ...raw, numeric_link: null }), 'mode'),
      'unknown',
    );
    assert.equal(
      writeAvailability(
        normalizeState({
          ...raw,
          stove: { ...raw.stove, mainboard_version: '2.30' },
        }),
        'mode',
      ),
      'unknown',
    );
  }
});

void test('brand-scoped fan eligibility and baking stay independent of reported fields', () => {
  const state = normalizeState(domo);
  assert.equal(
    writeAvailability(state, 'bake_target_temperature'),
    'supported',
  );

  state.stove = { ...state.stove, brand: 'ANIMO', modelId: 23 };
  assert.equal(
    writeAvailability(state, 'bake_target_temperature'),
    'unsupported',
  );
  assert.equal(supportsMultiAir(state), false);
  assert.equal(supportsMultiAir(state, true), true);

  state.stove.modelId = 4;
  assert.equal(supportsMultiAir(state), false);
  state.stove.modelId = 5;
  assert.equal(supportsMultiAir(state), true);
  state.stove.mainboardVersion = '2.30';
  assert.equal(supportsMultiAir(state, true), false);
});
