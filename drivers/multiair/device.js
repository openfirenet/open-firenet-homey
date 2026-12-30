const Homey = require('homey');
const { fanLevelFromSpeed, supportsMultiAir } = require('../../lib/multiair');
const REGULATION_CAPABILITY = 'multiair_regulation';
const MANUAL_LEVEL_KEY = 'lastManualLevel';
const MANUAL_LEVELS = [1, 2, 3, 4, 5];

class MultiAirDevice extends Homey.Device {
  #detach;
  #pending;
  #updating = false;

  async onInit() {
    const { mac, index } = this.getData();
    await this.setUnavailable(this.homey.__('errors.connection'));
    if (!this.hasCapability(REGULATION_CAPABILITY)) {
      await this.addCapability(REGULATION_CAPABILITY);
    }
    for (const [id, field, convert] of [
      ['onoff', 'active', (value) => value],
      [
        'multiair_speed',
        'level',
        (value) =>
          Number.isFinite(value) ? fanLevelFromSpeed(value / 100) : null,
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
    ]) {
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
    let capabilityUpdate;
    this.#detach = this.homey.app.bridges.attach(
      mac,
      {
        ...(stove.getStoreValue('connection') ?? {
          address: stove.getStoreValue('address'),
        }),
        interval: stove.getSetting('poll_interval'),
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
    const { mac } = this.getData();
    return this.homey.drivers
      .getDriver('stove')
      .getDevices()
      .find((device) => device.getData().id === mac);
  }

  manualLevel() {
    const observed = this.currentFan()?.level;
    if (MANUAL_LEVELS.includes(observed)) return observed;
    const saved = this.getStoreValue(MANUAL_LEVEL_KEY);
    return MANUAL_LEVELS.includes(saved) ? saved : MANUAL_LEVELS[0];
  }

  currentFan() {
    const stove = this.parentStove();
    const snapshot = stove?.bridgeSnapshot();
    return this.#detach &&
      snapshot?.fresh &&
      supportsMultiAir(snapshot.state, stove.getSetting('multiair_override'))
      ? snapshot.state.controls.multiAir[`fan${this.getData().index}`]
      : null;
  }

  async triggerChanges(snapshot, event) {
    const stove = this.parentStove();
    if (
      !stove ||
      !event.previousLinkedState ||
      !supportsMultiAir(snapshot.state, stove.getSetting('multiair_override'))
    )
      return;
    const key = `fan${this.getData().index}`;
    const previous = event.previousLinkedState.controls.multiAir[key];
    const next = snapshot.state.controls.multiAir[key];
    const fields = Object.keys(previous).filter(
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

  async onObservation(snapshot) {
    this.#pending = { snapshot };
    if (this.#updating) return;
    this.#updating = true;
    try {
      while (this.#pending) {
        const { snapshot: observation } = this.#pending;
        this.#pending = null;
        const stove = this.parentStove();
        const supported =
          stove &&
          observation?.fresh &&
          supportsMultiAir(
            observation.state,
            stove.getSetting('multiair_override'),
          );
        const fan = supported
          ? observation.state.controls.multiAir[`fan${this.getData().index}`]
          : null;
        const manualLevel = MANUAL_LEVELS.includes(fan?.level)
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
          multiair_speed: fan?.level > 0 ? fan.level * 20 : null,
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

module.exports = MultiAirDevice;
