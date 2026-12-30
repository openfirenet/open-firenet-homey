import { isIP } from 'node:net';
import { numericLinkFromScheduleCapacity } from './stove-compatibility';

type RawFields = Readonly<Record<string, unknown>>;

const STOVE_STATES = new Set([
  'off',
  'standby',
  'ignition',
  'flame_start',
  'heating',
  'cleaning',
  'burn_off',
  'splitlog',
  'splitlog_check',
  'splitlog_refuel',
  'splitlog_no_refuel',
  'unknown',
]);
const OPERATING_MODES = ['manual', 'auto', 'comfort'];
const SUPPORTED_SCHEDULE_SLOT_COUNTS = [1, 2];
const NO_ROOM_SENSOR_TEMPERATURES = [102.4, 1024];
const HOPPER_LID_OPEN_MASK = 2;
const LEGACY_BAKE_TARGET_INDEX = 5;
const LEGACY_FROST_ACTIVE_INDEX = 29;
const LEGACY_FROST_TARGET_INDEX = 30;
const LEGACY_ROOM_OFFSET_INDEX = 31;

function isRecord(value: unknown): value is RawFields {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asRecord(value: unknown): RawFields {
  return isRecord(value) ? value : {};
}

function asText(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function asNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asInteger(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value)
    ? value
    : null;
}

function asBoolean(value: unknown) {
  return typeof value === 'boolean' ? value : null;
}

function legacySwitch(value: unknown) {
  if (value === 0) return false;
  if (value === 1) return true;
  return asBoolean(value);
}

function fromTenths(value: unknown) {
  const integer = asInteger(value);
  return integer === null ? null : integer / 10;
}

function reported(record: RawFields, field: string, fallback: unknown) {
  return Object.hasOwn(record, field) ? record[field] : fallback;
}

function normalizeMac(value: unknown) {
  if (typeof value !== 'string') return null;
  const address = value.trim();
  if (
    !/^(?:[\da-f]{12}|[\da-f]{2}([:-])(?:[\da-f]{2}\1){4}[\da-f]{2})$/i.test(
      address,
    )
  ) {
    return null;
  }

  const hex = address.toLowerCase().replace(/[:-]/g, '');
  if (
    hex === '000000000000' ||
    (Number.parseInt(hex.slice(0, 2), 16) & 1) !== 0
  )
    return null;
  return hex.match(/.{2}/g)?.join(':') ?? null;
}

function normalizeBridge(device: RawFields, state: RawFields) {
  const ipAddress = asText(reported(device, 'ip', state.ip));
  return {
    mac: normalizeMac(device.mac ?? asRecord(state.status).mac),
    name: asText(device.name),
    firmwareVersion: asText(
      device.version ?? device.firmware_version ?? device.app_version,
    ),
    uptimeSeconds: asInteger(
      reported(device, 'uptime_seconds', state.uptime_seconds),
    ),
    network: {
      ipAddress: ipAddress && isIP(ipAddress) ? ipAddress : null,
      mode: asText(state.network_mode),
      wifiMode: asText(state.wifi_mode),
      wifiConnected: asBoolean(state.wifi_connected),
      ethernetEnabled: asBoolean(state.ethernet_enabled),
      ethernetConnected: asBoolean(state.ethernet_connected),
      wifiRssiDbm: asInteger(reported(device, 'wifi_rssi', device.rssi)),
    },
  };
}

function normalizeStove(
  state: RawFields,
  sensors: RawFields,
  rawSensors: RawFields,
  connected: boolean | null,
  numericLink: boolean | null,
) {
  const stove = asRecord(state.stove);
  const operatingState = asText(stove.state);
  const lidClosed = legacySwitch(rawSensors.hopperLidClosed);
  const stateMask = asInteger(stove.state_mask);
  const legacyLidOpen =
    stateMask === null ? null : (stateMask & HOPPER_LID_OPEN_MASK) !== 0;
  const externalRequest = asInteger(rawSensors.externalRequest);
  const slotsPerDay = asInteger(state.schedule_slots_per_day);
  const positions = Array.isArray(state.controls_pos)
    ? state.controls_pos
    : null;

  return {
    connected,
    brand: asText(stove.brand),
    modelId: asInteger(stove.model),
    modelName: asText(stove.model_name),
    mainboardVersion: asText(stove.mainboard_version),
    firmwareBuild: asText(stove.firmware_build),
    numericLink,
    controlRecordCount: positions?.every(Number.isSafeInteger)
      ? positions.length
      : null,
    protocolGeneration: asInteger(state.generation),
    versionProfile:
      state.version_frame === '?' ? null : asText(state.version_frame),
    scheduleSlotsPerDay:
      slotsPerDay !== null &&
      SUPPORTED_SCHEDULE_SLOT_COUNTS.includes(slotsPerDay)
        ? slotsPerDay
        : null,
    reportedScheduleSlotsPerDay:
      slotsPerDay !== null && slotsPerDay > 0 ? slotsPerDay : null,
    operatingState:
      operatingState &&
      (STOVE_STATES.has(operatingState) ? operatingState : 'unknown'),
    stateCode: asInteger(stove.state_code),
    subStateCode: asInteger(stove.sub_state),
    isBurning: asBoolean(stove.is_burning),
    hasError: asBoolean(stove.has_error),
    errorCode: asInteger(stove.error_code),
    errorSubCode: asInteger(stove.error_sub),
    warningCode: asInteger(stove.warning_code),
    hopperLidOpen: Object.hasOwn(rawSensors, 'hopperLidClosed')
      ? lidClosed === null
        ? null
        : !lidClosed
      : legacyLidOpen,
    externalRequest: asBoolean(
      reported(
        sensors,
        'external_request',
        externalRequest === null ? null : externalRequest !== 0,
      ),
    ),
  };
}

function normalizeFan(controls: RawFields, index: 1 | 2) {
  const level = asInteger(
    reported(
      controls,
      `convection_fan${index}_level`,
      controls[`convectionFan${index}Level`],
    ),
  );
  return {
    active: asBoolean(
      reported(
        controls,
        `convection_fan${index}_active`,
        legacySwitch(controls[`convectionFan${index}Active`]),
      ),
    ),
    level: level !== null && level >= 0 && level <= 5 ? level : null,
    trimPercent: asInteger(
      reported(
        controls,
        `convection_fan${index}_area`,
        controls[`convectionFan${index}Area`],
      ),
    ),
  };
}

function normalizeControls(
  controls: RawFields,
  positions: readonly unknown[],
  rawSensors: RawFields,
) {
  const modeCode = asInteger(
    reported(controls, 'mode_code', controls.operatingMode),
  );
  const operatingMode = reported(
    controls,
    'mode',
    modeCode === null ? undefined : OPERATING_MODES[modeCode],
  );
  const frostActive =
    controls.frostProtectionActive ?? positions[LEGACY_FROST_ACTIVE_INDEX];
  const positionFrostTarget = asInteger(positions[LEGACY_FROST_TARGET_INDEX]);
  const frostTarget =
    controls.frostProtectionTemp ??
    (positionFrostTarget !== null && positionFrostTarget > 0
      ? positionFrostTarget
      : null);
  const positionBakeTarget = asInteger(positions[LEGACY_BAKE_TARGET_INDEX]);
  const bakeTarget =
    controls.bakeTarget ??
    (positionBakeTarget !== null && positionBakeTarget > 0
      ? positionBakeTarget
      : null);
  const roomOffset =
    controls.roomTempOffset ?? positions[LEGACY_ROOM_OFFSET_INDEX];

  return {
    requestedOn: asBoolean(
      reported(controls, 'on', legacySwitch(controls.onOff)),
    ),
    operatingMode:
      OPERATING_MODES.find((mode) => mode === operatingMode) ?? null,
    operatingModeCode: modeCode,
    targetTemperatureC: asNumber(
      reported(
        controls,
        'target_temperature',
        fromTenths(controls.tempRoomTarget),
      ),
    ),
    heatingPowerPercent: asInteger(
      reported(controls, 'power_percent', controls.heatingPower),
    ),
    scheduleActive: asBoolean(
      reported(
        controls,
        'heating_times_active',
        legacySwitch(controls.heatingTimesActive),
      ),
    ),
    setbackTemperatureC: asNumber(
      reported(
        controls,
        'setback_temperature',
        fromTenths(controls.setBackTemp),
      ),
    ),
    frostProtectionActive: asBoolean(
      reported(controls, 'frost_protection_active', legacySwitch(frostActive)),
    ),
    frostProtectionTemperatureC: asNumber(
      reported(
        controls,
        'frost_protection_temperature',
        fromTenths(frostTarget),
      ),
    ),
    ecoMode: asBoolean(
      reported(controls, 'eco_mode', legacySwitch(controls.ecoMode)),
    ),
    ecoModePossible: asBoolean(
      reported(
        controls,
        'eco_mode_possible',
        legacySwitch(rawSensors.ecoModePossible),
      ),
    ),
    roomTemperatureOffsetC: asNumber(
      reported(controls, 'room_temperature_offset', fromTenths(roomOffset)),
    ),
    thermostatPowerLevel: asInteger(
      reported(controls, 'thermostat_power_level', controls.roomSensorPower),
    ),
    bakeTargetTemperatureC: asInteger(
      reported(controls, 'bake_target_temperature', bakeTarget),
    ),
    multiAir: {
      fan1: normalizeFan(controls, 1),
      fan2: normalizeFan(controls, 2),
    },
  };
}

function normalizeTelemetry(sensors: RawFields, rawSensors: RawFields) {
  const roomTemperature = asNumber(sensors.room_temperature);
  const missingRoomSensor =
    roomTemperature !== null &&
    NO_ROOM_SENSOR_TEMPERATURES.includes(roomTemperature);
  const roomSensorConnected = missingRoomSensor
    ? false
    : asBoolean(sensors.room_sensor_connected);
  return {
    roomSensorConnected,
    roomTemperatureC: roomSensorConnected === false ? null : roomTemperature,
    combustionTemperatureC: asNumber(sensors.combustion_temperature),
    mainboardTemperatureC: asNumber(sensors.board_temperature),
    actualHeatingPowerPercent: asInteger(sensors.power_actual_percent),
    pelletsConsumedKg: asInteger(sensors.pellets_total_kg),
    pelletOperatingHours: asInteger(sensors.pellet_hours),
    splitLogOperatingMinutes: asInteger(sensors.log_runtime),
    splitLogOperatingHours: asInteger(sensors.log_runtime_hours),
    serviceCountdownKg: asInteger(sensors.service_countdown_kg),
    ignitionCount: asInteger(
      reported(sensors, 'ignition_count', rawSensors.ignitionCount),
    ),
    onOffCycleCount: asInteger(
      reported(sensors, 'on_off_cycles', rawSensors.onOffCycles),
    ),
    draftFanRpm: asInteger(sensors.fan_speed_rpm),
    augerRpm: asInteger(sensors.auger_speed_rpm),
    airFlapsPercent: asNumber(sensors.air_flaps_percent),
    airFlapsTargetPercent: asNumber(sensors.air_flaps_target_percent),
    insertionMotorPerMille: asInteger(rawSensors.insertionMotor),
    insertionMotorCurrent: asInteger(rawSensors.insertionCurrent),
  };
}

function normalizeDiagnostics(state: RawFields, device: RawFields) {
  const health = asRecord(state.health);
  const usb = asRecord(state.usb);
  return {
    firmwareVariant: asText(device.firmware_variant),
    freeHeapBytes: asInteger(device.free_heap),
    minFreeHeapBytes: asInteger(health.min_free_heap),
    restartReason: asText(health.restart_reason),
    chipTemperatureC: asNumber(health.chip_temperature),
    wifiDisconnectCount: asInteger(health.wifi_disconnects),
    lastStoveFrameAgeSeconds: asInteger(health.stove_last_frame_seconds),
    stoveDetectionCount: asInteger(health.stove_detections),
    stoveLinkLossCount: asInteger(health.stove_link_losses),
    stoveDroppedRxBytes: asInteger(health.stove_rx_dropped_bytes),
    usbHostConnected: asBoolean(usb.host_connected),
    usbRxBytes: asInteger(usb.rx_bytes),
    framesReceived: asInteger(state.frames_in),
    framesSent: asInteger(state.frames_out),
    revision: asInteger(state.revision),
  };
}

export function normalizeState(state: unknown) {
  if (!isRecord(state))
    throw new TypeError('Expected an Open Firenet state object.');

  const device = asRecord(state.device);
  const bridge = normalizeBridge(device, state);
  const connected = asBoolean(device.connected) ?? asBoolean(state.version_ack);
  // The bridge emits default stove values before the link is established.
  const reportedStoveState = connected === true ? state : {};
  const numericLink = Object.hasOwn(reportedStoveState, 'numeric_link')
    ? asBoolean(reportedStoveState.numeric_link)
    : numericLinkFromScheduleCapacity(
        bridge.firmwareVersion,
        reportedStoveState.schedule_slots_per_day,
      );
  const sensors = asRecord(reportedStoveState.sensors);
  const rawSensors = asRecord(reportedStoveState.raw_sensors);
  // Numeric firmware can synthesize a positional array with zeros before its schedule fields.
  const positions =
    numericLink !== true && Array.isArray(reportedStoveState.controls_pos)
      ? reportedStoveState.controls_pos
      : [];

  return {
    bridge,
    stove: normalizeStove(
      reportedStoveState,
      sensors,
      rawSensors,
      connected,
      numericLink,
    ),
    controls: normalizeControls(
      asRecord(reportedStoveState.controls),
      positions,
      rawSensors,
    ),
    telemetry: normalizeTelemetry(sensors, rawSensors),
    diagnostics: normalizeDiagnostics(state, device),
  };
}

export type NormalizedState = ReturnType<typeof normalizeState>;
