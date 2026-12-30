import Homey = require('homey');
import type OpenFirenetApp = require('../../app');
import {
  fanLevelFromSpeed,
  isFanStove,
  supportsMultiAir,
} from '../../lib/multiair';
import type {
  BridgeSnapshot,
  ObservationEvent,
} from '../../lib/bridge-coordinator';
const REGULATION_CAPABILITY = 'multiair_regulation';
const MANUAL_LEVEL_KEY = 'lastManualLevel';
const MANUAL_LEVELS: readonly number[] = [1, 2, 3, 4, 5];

class MultiAirDevice extends Homey.Device {
  declare homey: Homey.Device['homey'] & { app: OpenFirenetApp };
  #detach: (() => void) | null = null;
  #pending: { snapshot: BridgeSnapshot | null } | null = null;
  #updating = false;

  fanIdentity(): { mac: string; index: 1 | 2 } {
    const mac: unknown = this.getData().mac;
    const index: unknown = this.getData().index;
    if (typeof mac !== 'string' || (index !== 1 && index !== 2))
      throw new Error(this.homey.__('errors.missing_identity'));
    return { mac, index };
  }

  async onInit() {
    const { mac, index } = this.fanIdentity();
    await this.setUnavailable(this.homey.__('errors.connection'));
    if (!this.hasCapability(REGULATION_CAPABILITY)) {
      await this.addCapability(REGULATION_CAPABILITY);
    }
    const listeners: [string, string, (value: unknown) => unknown][] = [
      ['onoff', 'active', (value) => value],
      [
        'multiair_speed',
        'level',
        (value) =>
          typeof value === 'number' ? fanLevelFromSpeed(value / 100) : null,
      ],
      [
        'multiair_auto',
        'level',
        (value) =>
          value === true ? 0 : value === false ? this.manualLevel() : null,
      ],
      ['multiair_trim', 'area', (value) => value],
      [
        REGULATION_CAPABILITY,
        'level',
        (value) => {
          if (value === 'auto') return 0;
          return MANUAL_LEVELS.find((level) => String(level) === value) ?? null;
        },
      ],
    ];
    for (const [id, field, convert] of listeners) {
      this.registerCapabilityListener(id, async (value) => {
        const stove = this.parentStove();
        if (!stove || !this.#detach)
          throw new Error(this.homey.__('errors.connection'));
        await stove.sendCommand(
          { [`convection_fan${index}_${field}`]: convert(value) },
          {
            fan: {
              index,
              attached: () =>
                Boolean(this.#detach && this.parentStove() === stove),
              override: () => stove.getSetting('multiair_override'),
            },
          },
        );
      });
    }
    const stove = this.parentStove();
    if (!stove) return;
    let capabilityUpdate: Promise<void> | undefined;
    const interval: unknown = stove.getSetting('poll_interval');
    this.#detach = this.homey.app.bridges.attach(
      mac,
      {
        ...stove.bridgeConnection(),
        interval: typeof interval === 'number' ? interval : undefined,
      },
      (snapshot, event) => {
        capabilityUpdate = this.onObservation(snapshot);
        return Promise.all([
          capabilityUpdate,
          this.triggerChanges(snapshot, event),
        ]);
      },
    );
    await capabilityUpdate;
  }

  parentStove() {
    const { mac } = this.fanIdentity();
    return this.homey.drivers
      .getDriver('stove')
      .getDevices()
      .filter(isFanStove)
      .find((device) => device.getData().id === mac);
  }

  manualLevel() {
    const observed = this.currentFan()?.level;
    if (typeof observed === 'number' && MANUAL_LEVELS.includes(observed))
      return observed;
    const saved: unknown = this.getStoreValue(MANUAL_LEVEL_KEY);
    return typeof saved === 'number' && MANUAL_LEVELS.includes(saved)
      ? saved
      : 1;
  }

  currentFan() {
    const stove = this.parentStove();
    const snapshot = stove?.bridgeSnapshot();
    return this.#detach &&
      stove &&
      snapshot?.fresh &&
      snapshot.state &&
      supportsMultiAir(snapshot.state, stove.getSetting('multiair_override'))
      ? snapshot.state.controls.multiAir[`fan${this.fanIdentity().index}`]
      : null;
  }

  async triggerChanges(snapshot: BridgeSnapshot, event: ObservationEvent) {
    const stove = this.parentStove();
    if (
      !stove ||
      !snapshot.state ||
      !event.previousLinkedState ||
      !supportsMultiAir(snapshot.state, stove.getSetting('multiair_override'))
    )
      return;
    const key = `fan${this.fanIdentity().index}` as const;
    const previous = event.previousLinkedState.controls.multiAir[key];
    const next = snapshot.state.controls.multiAir[key];
    const fields = (['active', 'level', 'trimPercent'] as const).filter(
      (field) =>
        previous[field] !== null &&
        next[field] !== null &&
        previous[field] !== next[field],
    );
    if (fields.length)
      await this.homey.flow
        .getDeviceTriggerCard('multiair_changed')
        .trigger(this, {}, { fields });
  }

  async onObservation(snapshot: BridgeSnapshot | null) {
    this.#pending = { snapshot };
    if (this.#updating) return;
    this.#updating = true;
    try {
      while (this.#pending) {
        const { snapshot: observation } = this.#pending;
        this.#pending = null;
        const stove = this.parentStove();
        const state = stove && observation?.fresh && observation.state;
        const fan =
          state &&
          stove &&
          supportsMultiAir(state, stove.getSetting('multiair_override'))
            ? state.controls.multiAir[`fan${this.fanIdentity().index}`]
            : null;
        const manualLevel =
          typeof fan?.level === 'number' && MANUAL_LEVELS.includes(fan.level)
            ? fan.level
            : null;
        if (
          manualLevel !== null &&
          this.getStoreValue(MANUAL_LEVEL_KEY) !== manualLevel
        ) {
          await this.setStoreValue(MANUAL_LEVEL_KEY, manualLevel);
        }
        const values = {
          onoff: fan?.active ?? null,
          multiair_auto: fan?.level == null ? null : fan.level === 0,
          multiair_speed:
            typeof fan?.level === 'number' && fan.level > 0
              ? fan.level * 20
              : null,
          multiair_trim: fan?.trimPercent ?? null,
          [REGULATION_CAPABILITY]:
            fan?.level === 0
              ? 'auto'
              : manualLevel === null
                ? null
                : String(manualLevel),
        };
        for (const [key, value] of Object.entries(values)) {
          if ((this.getCapabilityValue(key) ?? null) !== value)
            await this.setCapabilityValue(key, value);
        }
        if (fan && !this.getAvailable()) await this.setAvailable();
        if (!fan && this.getAvailable())
          await this.setUnavailable(this.homey.__('errors.connection'));
      }
    } finally {
      this.#updating = false;
    }
  }

  onUninit() {
    this.#detach?.();
    this.#detach = null;
    this.#pending = null;
  }

  onDeleted() {
    this.onUninit();
  }

  async parentRemoved() {
    this.onUninit();
    await this.onObservation(null);
  }
}

export = MultiAirDevice;
