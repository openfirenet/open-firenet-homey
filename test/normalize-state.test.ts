import assert = require('node:assert/strict');
import { test } from 'node:test';
import { normalizeState } from '../lib/normalize-state';
import state = require('./fixtures/state-5.4.0.json');
import legacyState = require('./fixtures/state-legacy.json');

void test('keeps malformed MultiAir levels unknown while preserving automatic regulation', () => {
  for (const invalidLevel of [-1, 6, 1.5, '3', null]) {
    const { controls } = normalizeState({
      ...state,
      controls: {
        ...state.controls,
        convection_fan1_level: invalidLevel,
        convection_fan2_level: 0,
      },
    });
    assert.equal(controls.multiAir.fan1.level, null);
    assert.equal(controls.multiAir.fan2.level, 0);
  }
});

void test('normalizes a populated 5.4.0 state without changing its observed units', () => {
  assert.deepEqual(normalizeState(state), {
    bridge: {
      mac: '02:ab:00:00:00:21',
      name: 'Open Firenet',
      firmwareVersion: '5.4.0',
      uptimeSeconds: 93784,
      network: {
        ipAddress: '192.0.2.21',
        mode: 'STA',
        wifiMode: 'STA',
        wifiConnected: true,
        ethernetEnabled: false,
        ethernetConnected: false,
        wifiRssiDbm: -51,
      },
    },
    stove: {
      connected: true,
      brand: 'RIKA',
      modelId: 23,
      modelName: 'DOMO BACK',
      mainboardVersion: '2.29',
      firmwareBuild: '12345',
      numericLink: false,
      controlRecordCount: null,
      protocolGeneration: 1,
      versionProfile: 'V3',
      scheduleSlotsPerDay: 2,
      reportedScheduleSlotsPerDay: 2,
      operatingState: 'burn_off',
      stateCode: 6,
      subStateCode: 0,
      isBurning: true,
      hasError: false,
      errorCode: 0,
      errorSubCode: 0,
      warningCode: 2,
      hopperLidOpen: false,
      externalRequest: false,
    },
    controls: {
      requestedOn: false,
      operatingMode: 'comfort',
      operatingModeCode: 2,
      targetTemperatureC: 21,
      heatingPowerPercent: 70,
      scheduleActive: true,
      setbackTemperatureC: 16,
      frostProtectionActive: true,
      frostProtectionTemperatureC: 8,
      ecoMode: false,
      ecoModePossible: true,
      roomTemperatureOffsetC: -1.2,
      thermostatPowerLevel: 3,
      bakeTargetTemperatureC: 180,
      multiAir: {
        fan1: { active: true, level: 0, trimPercent: 5 },
        fan2: { active: false, level: 3, trimPercent: -10 },
      },
    },
    telemetry: {
      roomSensorConnected: true,
      roomTemperatureC: 22.5,
      combustionTemperatureC: 168,
      mainboardTemperatureC: 27,
      actualHeatingPowerPercent: 0,
      pelletsConsumedKg: 7065,
      pelletOperatingHours: 4354,
      splitLogOperatingMinutes: 0,
      splitLogOperatingHours: 0,
      serviceCountdownKg: 699,
      ignitionCount: 1671,
      onOffCycleCount: 122,
      draftFanRpm: 1200,
      augerRpm: 0,
      airFlapsPercent: 5.5,
      airFlapsTargetPercent: 6,
      insertionMotorPerMille: 0,
      insertionMotorCurrent: 0,
    },
    diagnostics: {
      firmwareVariant: 'standard',
      freeHeapBytes: 123248,
      minFreeHeapBytes: 61772,
      restartReason: 'power_on',
      chipTemperatureC: 46.8,
      wifiDisconnectCount: 0,
      lastStoveFrameAgeSeconds: 1,
      stoveDetectionCount: 1,
      stoveLinkLossCount: 0,
      stoveDroppedRxBytes: 0,
      usbHostConnected: true,
      usbRxBytes: 4821,
      framesReceived: 212,
      framesSent: 792,
      revision: 0,
    },
  });
});

void test('keeps bridge and USB observations when the stove link is down', () => {
  const raw = {
    ...state,
    device: { ...state.device, connected: false },
    stove: {
      brand: null,
      model: null,
      model_name: null,
      mainboard_version: null,
      state: 'off',
      is_burning: false,
    },
    controls: { ...state.controls, on: false },
    sensors: { ...state.sensors, room_temperature: 0 },
  };

  const { bridge, stove, controls, telemetry, diagnostics } =
    normalizeState(raw);
  assert.equal(bridge.firmwareVersion, '5.4.0');
  assert.equal(bridge.network.wifiConnected, true);
  assert.equal(diagnostics.usbHostConnected, true);
  assert.equal(stove.connected, false);
  assert.equal(stove.brand, null);
  assert.equal(stove.modelId, null);
  assert.equal(stove.mainboardVersion, null);
  assert.equal(stove.operatingState, null);
  assert.equal(stove.isBurning, null);
  assert.equal(stove.scheduleSlotsPerDay, null);
  assert.equal(stove.reportedScheduleSlotsPerDay, null);
  assert.equal(controls.requestedOn, null);
  assert.equal(telemetry.roomTemperatureC, null);
  assert.equal(telemetry.pelletsConsumedKg, null);
});

void test('unknown stove connectivity suppresses readings and preserves bridge diagnostics', () => {
  for (const reportedConnected of [undefined, null, 'true']) {
    const raw = {
      ...state,
      device: { ...state.device, connected: reportedConnected },
      version_ack: undefined,
    };
    const { bridge, stove, controls, telemetry, diagnostics } =
      normalizeState(raw);
    assert.equal(stove.connected, null);
    assert.equal(stove.operatingState, null);
    assert.equal(stove.isBurning, null);
    assert.equal(stove.scheduleSlotsPerDay, null);
    assert.equal(controls.requestedOn, null);
    assert.equal(controls.targetTemperatureC, null);
    assert.equal(telemetry.roomTemperatureC, null);
    assert.equal(telemetry.pelletsConsumedKg, null);
    assert.equal(bridge.mac, '02:ab:00:00:00:21');
    assert.equal(diagnostics.usbHostConnected, true);
    assert.equal(diagnostics.lastStoveFrameAgeSeconds, 1);
  }
});

void test('uses a verified legacy acknowledgement when the canonical link flag is unavailable', () => {
  for (const connected of [undefined, null, 'true']) {
    const raw = { ...state, device: { ...state.device, connected } };
    const linked = normalizeState(raw);
    assert.equal(linked.stove.connected, true);
    assert.equal(linked.telemetry.roomTemperatureC, 22.5);

    const disconnected = normalizeState({ ...raw, version_ack: false });
    assert.equal(disconnected.stove.connected, false);
    assert.equal(disconnected.telemetry.roomTemperatureC, null);
  }
  const canonical = normalizeState({ ...state, version_ack: false });
  assert.equal(canonical.stove.connected, true);
  assert.equal(canonical.telemetry.roomTemperatureC, 22.5);
});

void test('preserves a reported link with null identity and keeps absent data unknown', () => {
  const raw = {
    device: { connected: true },
    stove: { brand: null, model: null, mainboard_version: null },
  };
  const { bridge, stove, controls, telemetry, diagnostics } =
    normalizeState(raw);
  assert.equal(stove.connected, true);
  assert.equal(stove.operatingState, null);
  assert.equal(stove.mainboardVersion, null);
  assert.equal(stove.modelId, null);
  assert.equal(bridge.mac, null);
  assert.equal(bridge.uptimeSeconds, null);
  assert.equal(controls.ecoModePossible, null);
  assert.deepEqual(controls.multiAir.fan1, {
    active: null,
    level: null,
    trimPercent: null,
  });
  assert.equal(telemetry.actualHeatingPowerPercent, null);
  assert.equal(telemetry.airFlapsTargetPercent, null);
  assert.equal(stove.hopperLidOpen, null);
  assert.equal(diagnostics.usbHostConnected, null);
  assert.equal(normalizeState({}).stove.connected, null);
});

void test('normalizes only valid MAC addresses and never substitutes an IP or hostname', () => {
  for (const mac of [
    '02:Ab:00:00:00:01',
    '02-Ab-00-00-00-01',
    '02AB00000001',
  ]) {
    assert.equal(
      normalizeState({ device: { mac } }).bridge.mac,
      '02:ab:00:00:00:01',
    );
  }
  for (const mac of [
    null,
    123,
    '',
    '192.0.2.2',
    'host.local',
    '02:AB-00:00:00:01',
    '02:AB:ZZ:00:00:01',
    '02:ab:00:00:01',
    '00:00:00:00:00:00',
    '01:ab:00:00:00:01',
    'ff-ff-ff-ff-ff-ff',
    'ffffffffffff',
  ]) {
    const normalized = normalizeState({
      device: { mac, ip: '192.0.2.21', name: 'bridge.local' },
    });
    assert.equal(normalized.bridge.mac, null);
  }
});

void test('converts only verified legacy fields and units', () => {
  const { bridge, stove, controls, telemetry } = normalizeState(legacyState);
  assert.equal(bridge.mac, '02:ab:00:00:00:22');
  assert.equal(bridge.firmwareVersion, '4.1.0');
  assert.equal(bridge.network.ipAddress, '192.0.2.22');
  assert.equal(bridge.network.wifiRssiDbm, -65);
  assert.equal(bridge.uptimeSeconds, 0);
  assert.equal(stove.connected, true);
  assert.equal(stove.brand, null);
  assert.equal(stove.mainboardVersion, '2.28');
  assert.equal(stove.scheduleSlotsPerDay, null);
  assert.equal(stove.hopperLidOpen, true);
  assert.equal(stove.externalRequest, false);
  assert.deepEqual(controls, {
    requestedOn: false,
    operatingMode: 'manual',
    operatingModeCode: 0,
    targetTemperatureC: 21.5,
    heatingPowerPercent: 65,
    scheduleActive: false,
    setbackTemperatureC: 16.5,
    frostProtectionActive: true,
    frostProtectionTemperatureC: 8,
    ecoMode: false,
    ecoModePossible: null,
    roomTemperatureOffsetC: -1.2,
    thermostatPowerLevel: 2,
    bakeTargetTemperatureC: 185,
    multiAir: {
      fan1: { active: true, level: 3, trimPercent: -5 },
      fan2: { active: null, level: null, trimPercent: null },
    },
  });
  assert.equal(telemetry.roomSensorConnected, false);
  assert.equal(telemetry.roomTemperatureC, null);
  assert.equal(telemetry.pelletsConsumedKg, 0);
  assert.equal(telemetry.ignitionCount, 0);
  assert.equal(telemetry.onOffCycleCount, 12);
});

void test('does not read schedule placeholders as legacy controls for a numeric link', () => {
  const controlsPos = Array(32).fill(0);
  controlsPos[5] = 190;
  controlsPos[29] = 1;
  controlsPos[30] = 70;
  controlsPos[31] = -5;
  const raw = { device: { connected: true }, controls_pos: controlsPos };
  const legacy = normalizeState(raw).controls;
  assert.equal(legacy.bakeTargetTemperatureC, 190);
  assert.equal(legacy.frostProtectionActive, true);
  assert.equal(legacy.frostProtectionTemperatureC, 7);
  assert.equal(legacy.roomTemperatureOffsetC, -0.5);

  const numeric = normalizeState({ ...raw, numeric_link: true }).controls;
  assert.equal(numeric.bakeTargetTemperatureC, null);
  assert.equal(numeric.frostProtectionActive, null);
  assert.equal(numeric.frostProtectionTemperatureC, null);
  assert.equal(numeric.roomTemperatureOffsetC, null);
});

void test('respects an absent room sensor and both published legacy sentinels', () => {
  for (const [reportedTemperature, reportedConnected] of [
    [22.5, false],
    [102.4, true],
    [1024, undefined],
    [null, false],
  ]) {
    const { telemetry } = normalizeState({
      device: { connected: true },
      sensors: {
        room_temperature: reportedTemperature,
        room_sensor_connected: reportedConnected,
      },
    });
    assert.equal(telemetry.roomSensorConnected, false);
    assert.equal(telemetry.roomTemperatureC, null);
  }
  const { telemetry } = normalizeState({
    device: { connected: true },
    sensors: { room_temperature: 0, room_sensor_connected: true },
  });
  assert.equal(telemetry.roomSensorConnected, true);
  assert.equal(telemetry.roomTemperatureC, 0);
});

void test('prioritizes canonical observations, including false, zero and null', () => {
  const raw = {
    ...state,
    status: { mac: '02:ab:00:00:00:99' },
    device: { ...state.device, rssi: -100 },
    controls: {
      ...state.controls,
      onOff: 1,
      operatingMode: 0,
      tempRoomTarget: 190,
      convectionFan1Level: 5,
      frost_protection_temperature: null,
      frostProtectionTemp: 80,
    },
    stove: { ...state.stove, state_mask: 2 },
    sensors: { ...state.sensors, ignition_count: null },
    raw_sensors: {
      ...state.raw_sensors,
      ignitionCount: 17,
      externalRequest: 1,
    },
  };

  const { bridge, stove, controls, telemetry } = normalizeState(raw);
  assert.equal(bridge.mac, '02:ab:00:00:00:21');
  assert.equal(bridge.network.wifiRssiDbm, -51);
  assert.equal(stove.hopperLidOpen, false);
  assert.equal(stove.externalRequest, false);
  assert.equal(controls.requestedOn, false);
  assert.equal(controls.operatingMode, 'comfort');
  assert.equal(controls.operatingModeCode, 2);
  assert.equal(controls.targetTemperatureC, 21);
  assert.equal(controls.multiAir.fan1.level, 0);
  assert.equal(controls.frostProtectionTemperatureC, null);
  assert.equal(telemetry.ignitionCount, null);
});

void test('rejects invalid types without clamping observed sensor values', () => {
  const normalized = normalizeState({
    device: { connected: true, uptime_seconds: Number.NaN },
    stove: { model: '23', is_burning: 1, has_error: 'false', error_code: 0 },
    controls: {
      on: 'false',
      tempRoomTarget: '210',
      power_percent: Number.POSITIVE_INFINITY,
    },
    sensors: {
      room_temperature: '21',
      combustion_temperature: Number.NEGATIVE_INFINITY,
      air_flaps_percent: 110.5,
      board_temperature: -12.5,
      fan_speed_rpm: '1400',
      on_off_cycles: 1.25,
      external_request: 1,
    },
  });
  assert.equal(normalized.bridge.uptimeSeconds, null);
  assert.equal(normalized.stove.connected, true);
  assert.equal(normalized.stove.modelId, null);
  assert.equal(normalized.stove.isBurning, null);
  assert.equal(normalized.stove.hasError, null);
  assert.equal(normalized.stove.errorCode, 0);
  assert.equal(normalized.stove.externalRequest, null);
  assert.equal(normalized.controls.requestedOn, null);
  assert.equal(normalized.controls.targetTemperatureC, null);
  assert.equal(normalized.controls.heatingPowerPercent, null);
  assert.equal(normalized.telemetry.roomTemperatureC, null);
  assert.equal(normalized.telemetry.combustionTemperatureC, null);
  assert.equal(normalized.telemetry.airFlapsPercent, 110.5);
  assert.equal(normalized.telemetry.mainboardTemperatureC, -12.5);
  assert.equal(normalized.telemetry.draftFanRpm, null);
  assert.equal(normalized.telemetry.onOffCycleCount, null);
});

void test('retains brand and model identity without inferring installed hardware', () => {
  for (const [brand, model, name] of [
    ['RIKA', 4, 'ROCO MULTIAIR'],
    ['ANIMO', 4, 'ADEVO'],
    ['ANIMO', 5, 'PURE'],
  ]) {
    const normalized = normalizeState({
      ...state,
      stove: { brand, model, model_name: name },
    });
    assert.equal(normalized.stove.brand, brand);
    assert.equal(normalized.stove.modelId, model);
    assert.equal(normalized.stove.modelName, name);
    assert.deepEqual(
      normalized.controls.multiAir,
      normalizeState(state).controls.multiAir,
    );
    assert.equal(Object.hasOwn(normalized.stove, 'multiAirSupported'), false);
  }
});

void test('keeps numeric and text mainboard profiles and their reported schedule capacity', () => {
  for (const [
    mainboardVersion,
    versionProfile,
    numericLink,
    protocolGeneration,
    slotsPerDay,
  ] of [
    ['2.25', '?', true, 0, 1],
    ['2.27', 'V1', false, 2, 2],
    ['2.28', 'V28', false, 1, 2],
    ['2.29', 'V3', false, 1, 2],
  ]) {
    const raw = {
      ...state,
      stove: { ...state.stove, mainboard_version: mainboardVersion },
      version_frame: versionProfile,
      numeric_link: numericLink,
      generation: protocolGeneration,
      schedule_slots_per_day: slotsPerDay,
    };
    const normalized = normalizeState(raw);
    assert.equal(normalized.bridge.firmwareVersion, '5.4.0');
    assert.equal(normalized.stove.mainboardVersion, mainboardVersion);
    assert.equal(
      normalized.stove.versionProfile,
      versionProfile === '?' ? null : versionProfile,
    );
    assert.equal(normalized.stove.numericLink, numericLink);
    assert.equal(normalized.stove.protocolGeneration, protocolGeneration);
    assert.equal(normalized.stove.scheduleSlotsPerDay, slotsPerDay);
    assert.equal(normalized.stove.reportedScheduleSlotsPerDay, slotsPerDay);
  }
});

void test('only exposes one or two slots as supported and retains unknown positive counts', () => {
  for (const value of [
    undefined,
    null,
    '2',
    0,
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
  ]) {
    const { stove } = normalizeState({
      ...state,
      schedule_slots_per_day: value,
    });
    assert.equal(stove.scheduleSlotsPerDay, null);
    assert.equal(stove.reportedScheduleSlotsPerDay, null);
  }

  const { stove } = normalizeState({ ...state, schedule_slots_per_day: 3 });
  assert.equal(stove.scheduleSlotsPerDay, null);
  assert.equal(stove.reportedScheduleSlotsPerDay, 3);
});

void test('ignores additional data and maps unknown operating states without mutating input', () => {
  const raw = {
    ...globalThis.structuredClone(state),
    unrecognized: { data: true },
    device: { ...state.device, wifi_ssid: 'omitted-from-domain' },
    stove: { ...state.stove, state: 'future_state', state_code: 99 },
    sensors: { ...state.sensors, extra_sensor: 100 },
  };
  const before = globalThis.structuredClone(raw);

  const normalized = normalizeState(raw);
  assert.equal(normalized.stove.operatingState, 'unknown');
  assert.equal(normalized.stove.stateCode, 99);
  assert.deepEqual(raw, before);
  assert.equal(Object.hasOwn(normalized, 'unrecognized'), false);
  assert.equal(Object.hasOwn(normalized.bridge.network, 'wifiSsid'), false);
  assert.deepEqual(normalized.telemetry, normalizeState(state).telemetry);
  assert.throws(() => normalizeState([]), TypeError);
});
