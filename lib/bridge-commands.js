const { setTimeout: delay } = require('node:timers/promises');
const { commandEntries } = require('./command-values');
const { OpenFirenetError } = require('./open-firenet-error');
const { supportsMultiAir } = require('./multiair');

const MAX_PENDING = 8;
const MAX_QUEUE_AGE_MS = 10000;
const CONFIRMATION_INTERVAL_MS = 750;
const CONFIRMATION_ATTEMPTS = 5;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function checkCommandAge(submitted) {
  if (Date.now() - submitted > MAX_QUEUE_AGE_MS) {
    throw new OpenFirenetError('stale_command', 'The queued command expired.');
  }
}

const fields = {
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
};
const baseControls = new Set([
  'on',
  'mode',
  'target_temperature',
  'power_percent',
]);
const numericControls = new Set([
  ...baseControls,
  'heating_times_active',
  'setback_temperature',
  'frost_protection_active',
  'frost_protection_temperature',
  'thermostat_power_level',
]);

function supportsCoreWrites(state) {
  const { bridge, stove } = state;
  return (
    bridge.firmwareVersion === '5.4.0' &&
    ((stove.numericLink === true && stove.mainboardVersion === '2.25') ||
      (stove.numericLink === false &&
        ((stove.versionProfile === 'V1' &&
          ['2.26', '2.27'].includes(stove.mainboardVersion)) ||
          (stove.versionProfile === 'V28' &&
            stove.mainboardVersion === '2.28') ||
          (stove.versionProfile === 'V3' &&
            stove.mainboardVersion === '2.29'))))
  );
}

function requireState(snapshot, mac) {
  if (!snapshot.fresh || snapshot.stoveConnected !== true) {
    throw new OpenFirenetError(
      'stove_not_ready',
      'A fresh stove link is required.',
    );
  }
  const { state } = snapshot;
  if (!mac || state.bridge.mac !== mac) {
    throw new OpenFirenetError('identity_mismatch', 'Bridge identity changed.');
  }
  if (!supportsCoreWrites(state)) {
    throw new OpenFirenetError(
      'unsupported_command',
      'Bridge write compatibility is unknown.',
    );
  }
  return state;
}

function validateControls(entries, state) {
  const { controls, stove } = state;
  for (const [key, value] of entries) {
    const available =
      Object.hasOwn(fields, key) && controls[fields[key]] !== null;
    const supported = stove.numericLink
      ? numericControls.has(key)
      : baseControls.has(key) ||
        (stove.versionProfile === 'V3' && stove.mainboardVersion === '2.29');
    if (
      !available ||
      !supported ||
      (key === 'bake_target_temperature' &&
        (stove.brand !== 'RIKA' || stove.modelId !== 23)) ||
      (key === 'eco_mode' && value && controls.ecoModePossible !== true)
    ) {
      throw new OpenFirenetError(
        'unsupported_command',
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
      (!Number.isInteger(value) ||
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

function canRequestStart({ stove, controls }) {
  return (
    stove.hasError === false &&
    (!stove.numericLink ||
      controls.requestedOn === true ||
      ([1, 11].includes(stove.stateCode) &&
        [0, 1].includes(stove.subStateCode)))
  );
}

function observedControl(state, key) {
  if (Object.hasOwn(fields, key)) return state.controls[fields[key]];
  const [, index, field] = /^convection_fan([12])_(active|level|area)$/.exec(
    key,
  );
  return state.controls.multiAir[`fan${index}`][
    field === 'area' ? 'trimPercent' : field
  ];
}

function validateFan(entries, state, { index, override, attached }) {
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

function scheduleSlots(state, current) {
  const count = state.stove.scheduleSlotsPerDay;
  if (
    current.slots_per_day !== count ||
    !(state.stove.numericLink
      ? count === 1 && state.stove.mainboardVersion === '2.25'
      : count === 2 &&
        state.stove.versionProfile === 'V3' &&
        state.stove.mainboardVersion === '2.29')
  ) {
    throw new OpenFirenetError(
      'unsupported_command',
      'Schedule compatibility is unknown.',
    );
  }
  return Object.fromEntries(
    WEEKDAYS.flatMap((day) =>
      Array.from({ length: count }, (_, index) => {
        const key = `heatTime${day}${index + 1}`;
        return [key, current.slots[key]];
      }),
    ),
  );
}

function validateSchedule(entries, state, current, expected) {
  const slots = scheduleSlots(state, current);
  if (
    expected &&
    Object.entries(slots).some(([key, value]) => expected[key] !== value)
  ) {
    throw new OpenFirenetError(
      'schedule_changed',
      'The schedule changed after it was opened.',
    );
  }
  const count = state.stove.scheduleSlotsPerDay;
  const updated = { ...current.slots, ...Object.fromEntries(entries) };
  for (const [key] of entries) {
    if (!Object.hasOwn(slots, key) || !Number.isSafeInteger(slots[key])) {
      throw new OpenFirenetError(
        'invalid_command',
        'Schedule slot is unsupported.',
      );
    }
    if (count === 1) continue;
    const day = key.slice(0, -1);
    const first = updated[`${day}1`];
    const second = updated[`${day}2`];
    commandEntries({ [`${day}1`]: first, [`${day}2`]: second }, true);
    if (
      first &&
      second &&
      Math.floor(first / 10000) < second % 10000 &&
      Math.floor(second / 10000) < first % 10000
    ) {
      throw new OpenFirenetError('invalid_command', 'Schedule slots overlap.');
    }
  }
}

class BridgeCommands {
  #tail = Promise.resolve();
  #pending = 0;
  #lifetime = new globalThis.AbortController();

  constructor(client, coordinator, mac, { wait = delay } = {}) {
    this.client = client;
    this.coordinator = coordinator;
    this.mac = mac;
    this.wait = wait;
  }

  dispose() {
    this.#lifetime.abort(
      new OpenFirenetError('cancelled', 'Bridge commands were stopped.'),
    );
  }

  async readSchedule() {
    const lifetime = this.#lifetime.signal;
    lifetime.throwIfAborted();
    await this.coordinator.refresh();
    return this.coordinator.write(async (snapshot, signal) => {
      const state = requireState(snapshot, this.mac);
      const current = await this.client.fetchSchedule({
        signal: globalThis.AbortSignal.any([signal, lifetime]),
      });
      const slots = scheduleSlots(state, current);
      commandEntries(slots, true);
      return {
        slots,
        slotsPerDay: state.stove.scheduleSlotsPerDay,
        active: state.controls.scheduleActive,
      };
    });
  }

  async execute(command, { schedule = false, fan, expected } = {}) {
    const entries = commandEntries(command, schedule);
    if (this.#pending >= MAX_PENDING)
      throw new OpenFirenetError('busy', 'Bridge command queue is full.');
    const submitted = Date.now();
    this.#pending++;
    const result = this.#tail.then(() =>
      this.#execute(entries, schedule, submitted, fan, expected),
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

  async #execute(entries, schedule, submitted, fan, expected) {
    const lifetime = this.#lifetime.signal;
    lifetime.throwIfAborted();
    checkCommandAge(submitted);
    await this.coordinator.refresh();
    const sent = await this.coordinator.write(async (snapshot, signal) => {
      signal = globalThis.AbortSignal.any([signal, lifetime]);
      signal.throwIfAborted();
      let state = requireState(snapshot, this.mac);
      let current;
      if (schedule) {
        current = await this.client.fetchSchedule({ signal });
        state = requireState(this.coordinator.snapshot, this.mac);
        validateSchedule(entries, state, current, expected);
        current = current.slots;
      } else {
        if (fan) validateFan(entries, state, fan);
        else validateControls(entries, state);
        current = Object.fromEntries(
          entries.map(([key]) => [key, observedControl(state, key)]),
        );
      }
      const changes = entries.filter(([key, value]) => current[key] !== value);
      if (!changes.length) return changes;
      checkCommandAge(submitted);
      const payload = Object.fromEntries(changes);
      try {
        await (schedule
          ? this.client.postSchedule(payload, { signal })
          : this.client.postControls(payload, { signal }));
      } catch (error) {
        const explicitRefusal = [
          'stove_not_ready',
          'not_accepted',
          'hostname_refused',
          'origin_refused',
          'cancelled',
        ];
        if (
          !(error instanceof OpenFirenetError) ||
          explicitRefusal.includes(error.code)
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

    let matches = [];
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
              entries.map(([key]) => [key, observedControl(state, key)]),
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

module.exports = { BridgeCommands, supportsCoreWrites, canRequestStart };
