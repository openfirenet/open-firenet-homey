import { setTimeout as delay } from 'node:timers/promises';
import { commandEntries, PACKED_TIME_BASE } from './command-values';
import { OpenFirenetError } from './open-firenet-error';
import { supportsMultiAir } from './multiair';
import { writeAvailability } from './stove-compatibility';
import type { BridgeCoordinator, BridgeSnapshot } from './bridge-coordinator';
import type { NormalizedState } from './normalize-state';
import type { OpenFirenetClient } from './open-firenet-client';

type CommandEntries = ReturnType<typeof commandEntries>;
type ConfirmationWait = (
  ms: number,
  value: undefined,
  options: { signal: AbortSignal },
) => Promise<unknown>;
type CommandClient = Pick<
  OpenFirenetClient,
  'fetchSchedule' | 'postControls' | 'postSchedule'
>;
interface FanCommandTarget {
  index: number;
  override: () => unknown;
  attached: () => boolean;
}
export interface CommandOptions {
  schedule?: boolean;
  fan?: FanCommandTarget;
}
type CommandOutcome =
  | { status: 'unchanged' }
  | {
      status: 'bridge_reported' | 'partially_reported' | 'unconfirmed';
      matches: string[];
    };

const MAX_PENDING = 8;
const MAX_QUEUE_AGE_MS = 10000;
const CONFIRMATION_INTERVAL_MS = 750;
const CONFIRMATION_ATTEMPTS = 5;
const EXPLICIT_WRITE_REFUSALS = new Set([
  'stove_not_ready',
  'not_accepted',
  'hostname_refused',
  'origin_refused',
  'password_required',
  'password_throttled',
]);

function checkCommandAge(submitted: number) {
  if (Date.now() - submitted > MAX_QUEUE_AGE_MS) {
    throw new OpenFirenetError('stale_command', 'The queued command expired.');
  }
}

const controlFields = {
  on: 'requestedOn',
  mode: 'operatingMode',
  target_temperature: 'targetTemperatureC',
  power_percent: 'heatingPowerPercent',
  heating_times_active: 'scheduleActive',
  setback_temperature: 'setbackTemperatureC',
  frost_protection_active: 'frostProtectionActive',
  frost_protection_temperature: 'frostProtectionTemperatureC',
  room_temperature_offset: 'roomTemperatureOffsetC',
  thermostat_power_level: 'thermostatPowerLevel',
  bake_target_temperature: 'bakeTargetTemperatureC',
  eco_mode: 'ecoMode',
} as const;

function isMappedControl(key: string): key is keyof typeof controlFields {
  return Object.hasOwn(controlFields, key);
}

function requireFeature(state: NormalizedState, feature: string) {
  const availability = writeAvailability(state, feature);
  if (availability === 'supported') return;
  throw new OpenFirenetError(
    availability === 'unavailable' ? 'stove_not_ready' : 'unsupported_command',
    `Control ${feature} is ${availability}.`,
  );
}

function requireState(snapshot: BridgeSnapshot, mac: string) {
  if (!snapshot.fresh || snapshot.stoveConnected !== true || !snapshot.state) {
    throw new OpenFirenetError(
      'stove_not_ready',
      'A fresh stove link is required.',
    );
  }
  const { state } = snapshot;
  if (!mac || state.bridge.mac !== mac) {
    throw new OpenFirenetError('identity_mismatch', 'Bridge identity changed.');
  }
  return state;
}

function validateControls(entries: CommandEntries, state: NormalizedState) {
  const { controls, stove } = state;
  for (const [key, value] of entries) {
    requireFeature(state, key);
    if (
      !isMappedControl(key) ||
      controls[controlFields[key]] == null ||
      (key === 'eco_mode' && value && controls.ecoModePossible !== true)
    ) {
      throw new OpenFirenetError(
        'stove_not_ready',
        `Control ${key} is unavailable.`,
      );
    }
    if (key === 'on' && value && !canRequestStart(state)) {
      throw new OpenFirenetError(
        'stove_not_ready',
        'The stove cannot accept a start request in its current state.',
      );
    }
    if (
      key === 'setback_temperature' &&
      stove.numericLink &&
      (typeof value !== 'number' ||
        !Number.isInteger(value) ||
        entries.some(([other]) => other === 'target_temperature') ||
        value < 12 ||
        value > 22 ||
        controls.targetTemperatureC === null ||
        value > controls.targetTemperatureC - 2)
    ) {
      throw new OpenFirenetError(
        'invalid_command',
        'Setback temperature is invalid for this stove.',
      );
    }
  }
}

function canRequestStart({ stove, controls }: NormalizedState) {
  return (
    stove.hasError === false &&
    (!stove.numericLink ||
      controls.requestedOn === true ||
      ((stove.stateCode === 1 || stove.stateCode === 11) &&
        (stove.subStateCode === 0 || stove.subStateCode === 1)))
  );
}

function observedControl(state: NormalizedState, key: string) {
  if (isMappedControl(key)) return state.controls[controlFields[key]];
  const [, index, field] =
    /^convection_fan([12])_(active|level|area)$/.exec(key) ?? [];
  if (index !== '1' && index !== '2') return null;
  const fan = state.controls.multiAir[`fan${index}`];
  if (field === 'area') return fan.trimPercent;
  if (field === 'active' || field === 'level') return fan[field];
  return null;
}

function validateFan(
  entries: CommandEntries,
  state: NormalizedState,
  { index, override, attached }: FanCommandTarget,
) {
  requireFeature(state, 'multiair');
  if (
    ![1, 2].includes(index) ||
    !attached() ||
    !supportsMultiAir(state, override())
  ) {
    throw new OpenFirenetError(
      'unsupported_command',
      'MultiAir is unavailable.',
    );
  }
  const prefix = `convection_fan${index}_`;
  if (
    entries.some(
      ([key]) =>
        !key.startsWith(prefix) || observedControl(state, key) === null,
    )
  ) {
    throw new OpenFirenetError(
      'unsupported_command',
      'The fan setting is unavailable.',
    );
  }
}

function validateSchedule(
  entries: CommandEntries,
  state: NormalizedState,
  current: Awaited<ReturnType<CommandClient['fetchSchedule']>>,
) {
  requireFeature(state, 'schedule');
  const count = state.stove.numericLink ? 1 : 2;
  if (
    state.stove.scheduleSlotsPerDay !== count ||
    current.slots_per_day !== count
  ) {
    throw new OpenFirenetError(
      'unsupported_command',
      'Schedule capacity is inconsistent.',
    );
  }
  const updated = { ...current.slots, ...Object.fromEntries(entries) };
  const changedDays = new Set();
  for (const [key] of entries) {
    if (Number(key.at(-1)) > count) {
      throw new OpenFirenetError(
        'schedule_slot',
        'Schedule slot is unsupported.',
      );
    }
    if (!Number.isSafeInteger(current.slots[key])) {
      throw new OpenFirenetError(
        'invalid_command',
        'Schedule slot is unsupported.',
      );
    }
    changedDays.add(key.slice(0, -1));
  }
  if (count === 1) return;
  for (const day of changedDays) {
    const first = updated[`${day}1`];
    const second = updated[`${day}2`];
    commandEntries({ [`${day}1`]: first, [`${day}2`]: second }, true);
    if (
      typeof first === 'number' &&
      first !== 0 &&
      typeof second === 'number' &&
      second !== 0 &&
      Math.floor(first / PACKED_TIME_BASE) < second % PACKED_TIME_BASE &&
      Math.floor(second / PACKED_TIME_BASE) < first % PACKED_TIME_BASE
    ) {
      throw new OpenFirenetError('schedule_overlap', 'Schedule slots overlap.');
    }
  }
}

export class BridgeCommands {
  #tail = Promise.resolve();
  #pending = 0;
  #lifetime = new globalThis.AbortController();

  constructor(
    readonly client: CommandClient,
    readonly coordinator: BridgeCoordinator,
    readonly mac: string,
    { wait = delay }: { wait?: ConfirmationWait } = {},
  ) {
    this.wait = wait;
  }

  readonly wait: ConfirmationWait;

  dispose() {
    this.#lifetime.abort(
      new OpenFirenetError('cancelled', 'Bridge commands were stopped.'),
    );
  }

  async execute(
    command: unknown,
    { schedule = false, fan }: CommandOptions = {},
  ): Promise<CommandOutcome> {
    const entries = commandEntries(command, schedule);
    if (this.#pending >= MAX_PENDING)
      throw new OpenFirenetError('busy', 'Bridge command queue is full.');
    const submitted = Date.now();
    this.#pending++;
    const result = this.#tail.then(() =>
      this.#execute(entries, schedule, submitted, fan),
    );
    this.#tail = result.then(
      () => {
        this.#pending--;
      },
      () => {
        this.#pending--;
      },
    );
    return result;
  }

  async #execute(
    entries: CommandEntries,
    schedule: boolean,
    submitted: number,
    fan?: FanCommandTarget,
  ): Promise<CommandOutcome> {
    const lifetime = this.#lifetime.signal;
    lifetime.throwIfAborted();
    checkCommandAge(submitted);
    await this.coordinator.refresh();
    let postStarted = false;
    try {
      const sent = await this.coordinator.write(async (snapshot, signal) => {
        signal = globalThis.AbortSignal.any([signal, lifetime]);
        signal.throwIfAborted();
        let state = requireState(snapshot, this.mac);
        let current: Record<string, unknown>;
        if (schedule) {
          requireFeature(state, 'schedule');
          const scheduleState = await this.client.fetchSchedule({ signal });
          state = requireState(this.coordinator.snapshot, this.mac);
          validateSchedule(entries, state, scheduleState);
          current = scheduleState.slots;
        } else {
          if (fan) validateFan(entries, state, fan);
          else validateControls(entries, state);
          current = Object.fromEntries(
            entries.map(([key]) => [key, observedControl(state, key)]),
          );
        }
        const changes = entries.filter(
          ([key, value]) => current[key] !== value,
        );
        if (!changes.length) return changes;
        checkCommandAge(submitted);
        const payload = Object.fromEntries(changes);
        signal.throwIfAborted();
        postStarted = true;
        try {
          await (schedule
            ? this.client.postSchedule(payload, { signal })
            : this.client.postControls(payload, { signal }));
        } catch (error) {
          if (
            !(error instanceof OpenFirenetError) ||
            error.code === 'cancelled' ||
            EXPLICIT_WRITE_REFUSALS.has(error.code)
          )
            throw error;
          throw new OpenFirenetError(
            'unconfirmed',
            'The result of the write is unknown.',
            { cause: error },
          );
        }
        return changes;
      });
      if (!sent.length) return { status: 'unchanged' };
      return await this.#confirm(sent, schedule, lifetime);
    } catch (error) {
      const interrupted =
        (error instanceof OpenFirenetError &&
          ['cancelled', 'identity_mismatch'].includes(error.code)) ||
        (lifetime.aborted &&
          error instanceof Error &&
          error.name === 'AbortError');
      if (postStarted && interrupted) {
        throw new OpenFirenetError(
          'unconfirmed',
          'The result of the write is unknown.',
          { cause: error },
        );
      }
      throw error;
    }
  }

  async #confirm(
    sent: CommandEntries,
    schedule: boolean,
    lifetime: AbortSignal,
  ): Promise<CommandOutcome> {
    let matches: string[] = [];
    for (let attempt = 0; attempt < CONFIRMATION_ATTEMPTS; attempt++) {
      if (attempt)
        await this.wait(CONFIRMATION_INTERVAL_MS, undefined, {
          signal: lifetime,
        });
      lifetime.throwIfAborted();
      try {
        const state = requireState(await this.coordinator.refresh(), this.mac);
        const observed = schedule
          ? await this.coordinator.write(async (snapshot, signal) => {
              requireState(snapshot, this.mac);
              return (
                await this.client.fetchSchedule({
                  signal: globalThis.AbortSignal.any([signal, lifetime]),
                })
              ).slots;
            })
          : Object.fromEntries(
              sent.map(([key]) => [key, observedControl(state, key)]),
            );
        matches = sent
          .filter(([key, value]) => observed[key] === value)
          .map(([key]) => key);
        if (matches.length === sent.length)
          return { status: 'bridge_reported', matches };
      } catch (error) {
        lifetime.throwIfAborted();
        if (
          !(error instanceof OpenFirenetError) ||
          ['identity_mismatch', 'cancelled'].includes(error.code)
        )
          throw error;
        matches = [];
      }
    }
    return {
      status: matches.length ? 'partially_reported' : 'unconfirmed',
      matches,
    };
  }
}
