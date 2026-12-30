import type Homey = require('homey');
import type StoveDevice = require('./device');
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PACKED_TIME_BASE } from '../../lib/command-values';
import type {
  BridgeSnapshot,
  ObservationEvent,
} from '../../lib/bridge-coordinator';
import type { NormalizedState } from '../../lib/normalize-state';
import {
  registerDiagnosticFlows,
  triggerDiagnosticFlows,
} from './diagnostic-flows';

type HomeyContext = Homey.Device['homey'];
interface OperatingStateLabel {
  id: string;
  title: { en: string; fr: string };
}

function readOperatingStateLabels(): OperatingStateLabel[] {
  const manifest: unknown = JSON.parse(
    readFileSync(join(__dirname, '../../app.json'), 'utf8'),
  );
  if (
    !manifest ||
    typeof manifest !== 'object' ||
    !('capabilities' in manifest)
  )
    return [];
  const { capabilities } = manifest;
  if (
    !capabilities ||
    typeof capabilities !== 'object' ||
    !('stove_state' in capabilities)
  )
    return [];
  const state = capabilities.stove_state;
  if (
    !state ||
    typeof state !== 'object' ||
    !('values' in state) ||
    !Array.isArray(state.values)
  )
    return [];
  const values: unknown[] = state.values;
  return values.filter(
    (value): value is OperatingStateLabel =>
      !!value &&
      typeof value === 'object' &&
      'id' in value &&
      typeof value.id === 'string' &&
      'title' in value &&
      !!value.title &&
      typeof value.title === 'object' &&
      'en' in value.title &&
      typeof value.title.en === 'string' &&
      'fr' in value.title &&
      typeof value.title.fr === 'string',
  );
}

const operatingStateLabels = readOperatingStateLabels();
type StoveSettingArgs = { device: StoveDevice; selection: string };
type ReadingArgs = { reading: string; direction: unknown; threshold: unknown };
type Readings = Record<string, [number | null, number | null]>;
interface FlowObservation {
  events: string[];
  readings?: Readings;
  operatingState?: string | null;
}

function hasKey<T extends object>(record: T, key: PropertyKey): key is keyof T {
  return Object.hasOwn(record, key);
}
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
const weekend = ['Sat', 'Sun'];
const scheduleDays = [...weekdays, ...weekend];
const scheduleGroups = { weekdays, weekend, every_day: scheduleDays };

function registerScheduleActions(
  flow: HomeyContext['flow'],
  homey: HomeyContext,
) {
  for (const action of ['set', 'clear']) {
    flow
      .getActionCard(`stove_${action}_schedule_slot`)
      .registerRunListener(
        async ({
          device,
          day,
          slot,
          start,
          end,
        }: {
          device: StoveDevice;
          day: unknown;
          slot: unknown;
          start: unknown;
          end: unknown;
        }) => {
          const days =
            typeof day === 'string' && hasKey(scheduleGroups, day)
              ? scheduleGroups[day]
              : typeof day === 'string' && scheduleDays.includes(day)
                ? [day]
                : null;
          if (!days) throw new Error(homey.__('errors.invalid_command'));
          if (slot !== '1' && slot !== '2')
            throw new Error(homey.__('errors.schedule_slot'));
          let packed = 0;
          if (action === 'set') {
            const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
            if (
              typeof start !== 'string' ||
              start.length !== 5 ||
              !clock.test(start) ||
              typeof end !== 'string' ||
              end.length !== 5 ||
              (!clock.test(end) && end !== '24:00') ||
              start >= end
            ) {
              throw new Error(homey.__('errors.schedule_time'));
            }
            packed =
              Number(start.replace(':', '')) * PACKED_TIME_BASE +
              Number(end.replace(':', ''));
          }
          const slots = Object.fromEntries(
            days.map((day) => [`heatTime${day}${slot}`, packed]),
          );
          await device.sendCommand(slots, { schedule: true });
          return true;
        },
      );
  }
}

const comparable = (before: unknown, after: unknown) =>
  before != null && after != null && before !== after;

const numericFields = {
  room: (s) => s.telemetry.roomTemperatureC,
  target: (s) => s.controls.targetTemperatureC,
  power: (s) => s.controls.heatingPowerPercent,
  actual: (s) => s.telemetry.actualHeatingPowerPercent,
  pellets: (s) => s.telemetry.pelletsConsumedKg,
  maintenance: (s) => s.telemetry.serviceCountdownKg,
} satisfies Record<string, (state: NormalizedState) => number | null>;

const conditions = {
  on: (s) => s.controls.requestedOn,
  off: (s) => s.controls.requestedOn === false,
  heating: (s) => s.stove.operatingState === 'heating',
  combustion: (s) => s.stove.isBurning,
  error: (s) => s.stove.hasError,
  warning: (s) =>
    s.stove.warningCode == null ? null : s.stove.warningCode !== 0,
  lid_open: (s) => s.stove.hopperLidOpen,
  lid_closed: (s) =>
    s.stove.hopperLidOpen == null ? null : !s.stove.hopperLidOpen,
  schedule: (s) => s.controls.scheduleActive,
  eco: (s) => s.controls.ecoMode,
  frost: (s) => s.controls.frostProtectionActive,
} satisfies Record<string, (state: NormalizedState) => boolean | null>;

const actionFields = new Set([
  'mode',
  'power_percent',
  'heating_times_active',
  'setback_temperature',
  'eco_mode',
  'frost_protection_active',
  'frost_protection_temperature',
  'room_temperature_offset',
  'thermostat_power_level',
  'bake_target_temperature',
]);

export function observationEvents(
  snapshot: BridgeSnapshot,
  event: ObservationEvent,
): FlowObservation {
  const events: string[] = [];
  if (event.bridgeReachabilityChange !== null)
    events.push(
      event.bridgeReachabilityChange ? 'bridge_restored' : 'bridge_lost',
    );
  if (event.stoveConnectionChange !== null)
    events.push(event.stoveConnectionChange ? 'stove_restored' : 'stove_lost');
  const before = event.previousLinkedState;
  const after = snapshot.state;
  if (!before || !after) return { events };
  const changes = [
    ['requested', before.controls.requestedOn, after.controls.requestedOn],
    ['mode', before.controls.operatingMode, after.controls.operatingMode],
    [
      'power',
      before.controls.heatingPowerPercent,
      after.controls.heatingPowerPercent,
    ],
    ['eco', before.controls.ecoMode, after.controls.ecoMode],
    ['schedule', before.controls.scheduleActive, after.controls.scheduleActive],
    ['state', before.stove.operatingState, after.stove.operatingState],
    ['error_code', before.stove.errorCode, after.stove.errorCode],
  ] as const;
  for (const [key, from, to] of changes) {
    if (key === 'state' && (from === 'unknown' || to === 'unknown')) continue;
    if (comparable(from, to)) events.push(key);
  }
  if (events.includes('requested'))
    events.push(after.controls.requestedOn ? 'turned_on' : 'turned_off');
  if (events.includes('state')) {
    if (after.stove.operatingState === 'ignition') events.push('ignition');
    if (after.stove.operatingState === 'heating')
      events.push('heating_started');
    if (before.stove.operatingState === 'heating')
      events.push('heating_stopped');
  }
  for (const [from, to, enabled, disabled] of [
    [
      before.stove.isBurning,
      after.stove.isBurning,
      'combustion_started',
      'combustion_ended',
    ],
    [
      before.stove.hasError,
      after.stove.hasError,
      'error_appeared',
      'error_cleared',
    ],
    [
      before.stove.hopperLidOpen,
      after.stove.hopperLidOpen,
      'lid_opened',
      'lid_closed',
    ],
  ] as const) {
    if (comparable(from, to)) events.push(to ? enabled : disabled);
  }
  if (
    comparable(before.stove.warningCode, after.stove.warningCode) &&
    after.stove.warningCode !== null &&
    after.stove.warningCode > 0
  )
    events.push('warning');
  const target = after.controls.targetTemperatureC;
  if (
    Number.isFinite(target) &&
    before.controls.targetTemperatureC === target &&
    crosses(
      before.telemetry.roomTemperatureC,
      after.telemetry.roomTemperatureC,
      'above',
      target,
    )
  )
    events.push('target_reached');
  const readings = Object.fromEntries<[number | null, number | null]>(
    Object.entries(numericFields).map(([key, read]) => [
      key,
      [read(before), read(after)],
    ]),
  );
  return {
    events,
    readings,
    operatingState: events.includes('state')
      ? after.stove.operatingState
      : null,
  };
}

export function crosses(
  from: unknown,
  to: unknown,
  direction: unknown,
  threshold: unknown,
) {
  if (
    typeof from !== 'number' ||
    typeof to !== 'number' ||
    typeof threshold !== 'number' ||
    ![from, to, threshold].every(Number.isFinite)
  )
    return false;
  if (direction === 'above') return from < threshold && to >= threshold;
  if (direction === 'below') return from > threshold && to <= threshold;
  return false;
}

function linkedState(device: StoveDevice) {
  const snapshot = device.bridgeSnapshot();
  return snapshot?.fresh && snapshot.stoveConnected === true
    ? snapshot.state
    : null;
}

export function registerStoveFlows(homey: HomeyContext) {
  const flow = homey.flow;
  registerScheduleActions(flow, homey);
  registerDiagnosticFlows(homey, linkedState);
  flow
    .getDeviceTriggerCard('stove_event')
    .registerRunListener(
      ({ event }: { event: string }, state: FlowObservation) =>
        state.events.includes(event),
    );
  flow
    .getDeviceTriggerCard('stove_enters_state')
    .registerRunListener(
      ({ selection }: { selection: string }, state: FlowObservation) =>
        selection === state.operatingState,
    );
  flow
    .getDeviceTriggerCard('stove_crosses_threshold')
    .registerRunListener(
      (
        { reading, direction, threshold }: ReadingArgs,
        state: FlowObservation,
      ) => {
        const values = hasKey(numericFields, reading)
          ? state.readings?.[reading]
          : null;
        return Boolean(
          values && crosses(values[0], values[1], direction, threshold),
        );
      },
    );
  flow
    .getConditionCard('stove_status')
    .registerRunListener(({ device, selection }: StoveSettingArgs) => {
      if (selection === 'bridge')
        return device.bridgeSnapshot()?.bridgeReachable === true;
      if (selection === 'stove')
        return device.bridgeSnapshot()?.stoveConnected === true;
      const state = linkedState(device);
      const result =
        state && hasKey(conditions, selection) && conditions[selection](state);
      if (
        result == null &&
        ['error', 'warning', 'lid_open', 'lid_closed'].includes(selection)
      )
        throw new Error(homey.__('diagnostics.unavailable'));
      return result === true;
    });
  flow
    .getConditionCard('stove_is_state')
    .registerRunListener(
      ({ device, selection }: StoveSettingArgs) =>
        linkedState(device)?.stove.operatingState === selection,
    );
  flow
    .getConditionCard('stove_is_mode')
    .registerRunListener(
      ({ device, selection }: StoveSettingArgs) =>
        linkedState(device)?.controls.operatingMode === selection,
    );
  flow
    .getConditionCard('stove_compare_reading')
    .registerRunListener(
      ({
        device,
        reading,
        direction,
        threshold,
      }: ReadingArgs & { device: StoveDevice }) => {
        const state = linkedState(device);
        if (
          !state ||
          !hasKey(numericFields, reading) ||
          typeof threshold !== 'number' ||
          !Number.isFinite(threshold)
        )
          return false;
        const value = numericFields[reading](state);
        return (
          value !== null &&
          Number.isFinite(value) &&
          (direction === 'above'
            ? value > threshold
            : direction === 'below' && value < threshold)
        );
      },
    );
  for (const key of actionFields) {
    flow
      .getActionCard(`stove_set_${key}`)
      .registerRunListener(
        async ({ device, value }: { device: StoveDevice; value: unknown }) => {
          await device.sendCommand({
            [key]: value === 'true' ? true : value === 'false' ? false : value,
          });
          return true;
        },
      );
  }
}

export async function triggerStoveFlows(
  device: StoveDevice,
  snapshot: BridgeSnapshot,
  event: ObservationEvent,
) {
  const state = observationEvents(snapshot, event);
  const flow = device.homey.flow;
  const triggers = triggerDiagnosticFlows(
    device,
    snapshot,
    event.previousLinkedState,
  );
  if (state.events.length)
    triggers.push(
      flow.getDeviceTriggerCard('stove_event').trigger(device, {}, state),
    );
  if (state.operatingState) {
    const language = device.homey.i18n.getLanguage();
    const value = operatingStateLabels.find(
      ({ id }) => id === state.operatingState,
    );
    if (value)
      triggers.push(
        flow.getDeviceTriggerCard('stove_enters_state').trigger(
          device,
          {
            operating_state:
              language === 'fr' ? value.title.fr : value.title.en,
          },
          state,
        ),
      );
  }
  if (
    state.readings &&
    Object.values(state.readings).some(([a, b]) => comparable(a, b))
  ) {
    triggers.push(
      flow
        .getDeviceTriggerCard('stove_crosses_threshold')
        .trigger(device, {}, state),
    );
  }
  await Promise.all(triggers);
}
