const Homey = require('homey');
const { commandKeys, stoveCapabilities } = require('./capabilities');
const { OpenFirenetError } = require('../../lib/open-firenet-error');
const { triggerStoveFlows } = require('./flows');
const {
  DEFAULT_POLL_INTERVAL_MS,
  validatePollInterval,
} = require('../../lib/bridge-coordinator');

class StoveDevice extends Homey.Device {
  #updating = false;
  #pending = null;

  async onInit() {
    const legacy = this.getStoreValue('connection');
    if (legacy) {
      await this.saveBridgeConnection(legacy.address, legacy.password ?? '');
      await this.unsetStoreValue('connection');
    }
    const interval =
      this.getSetting('poll_interval') ?? DEFAULT_POLL_INTERVAL_MS;
    await this.setUnavailable(this.homey.__('errors.connection'));
    for (const [capability, key] of Object.entries(commandKeys)) {
      this.registerCapabilityListener(capability, (value) =>
        this.sendCommand({ [key]: value }),
      );
    }
    this.detach = this.homey.app.bridges.attach(
      this.getData().id,
      {
        ...this.bridgeConnection(),
        interval,
      },
      (snapshot, event) =>
        Promise.all([
          this.onObservation(snapshot),
          triggerStoveFlows(this, snapshot, event),
        ]),
    );
  }

  onUninit() {
    this.detach?.();
    this.#pending = null;
  }

  async onDeleted() {
    this.onUninit();
    const fans = this.homey.drivers.getDriver('multiair').getDevices();
    await Promise.all(
      fans
        .filter((fan) => fan.getData().mac === this.getData().id)
        .map((fan) => fan.parentRemoved()),
    );
  }

  bridgeConnection() {
    return {
      address: this.getStoreValue('address'),
      password: this.getSetting('bridge_password') ?? '',
    };
  }

  async saveBridgeConnection(address, password) {
    const previous = this.getStoreValue('address');
    if (address !== previous) await this.setStoreValue('address', address);
    try {
      await this.setSettings({ bridge_password: password });
    } catch {
      if (address !== previous) await this.setStoreValue('address', previous);
      throw new OpenFirenetError(
        'connection',
        'Unable to save bridge settings.',
      );
    }
  }

  async onSettings({ newSettings, changedKeys }) {
    const bridges = this.homey.app.bridges;
    const mac = this.getData().id;
    const intervalChanged = changedKeys.includes('poll_interval');
    if (intervalChanged) {
      try {
        validatePollInterval(newSettings.poll_interval);
      } catch {
        throw new Error(this.homey.__('errors.poll_interval'));
      }
    }
    if (changedKeys.includes('bridge_password')) {
      const password = newSettings.bridge_password;
      if (typeof password !== 'string' || password.includes('\0'))
        throw new Error(this.homey.__('errors.password_required'));
      const { address } = this.bridgeConnection();
      try {
        await bridges.repair(mac, address, {
          password,
          persist: (value) => this.saveBridgeConnection(value, password),
        });
      } catch (error) {
        const messages = [
          'password_required',
          'password_throttled',
          'hostname_refused',
          'origin_refused',
          'identity_mismatch',
          'incompatible_api',
          'busy',
        ];
        const key = messages.includes(error.code) ? error.code : 'connection';
        throw new Error(this.homey.__(`errors.${key}`), {
          // eslint-disable-next-line preserve-caught-error -- SDK errors may include submitted settings.
          cause: error instanceof OpenFirenetError ? error : undefined,
        });
      }
    }
    if (intervalChanged) bridges.setInterval(mac, newSettings.poll_interval);
  }

  async sendCommand(command, options) {
    const bridge = this.homey.app.bridges.get(this.getData().id);
    if (!bridge) throw new Error(this.homey.__('errors.connection'));
    try {
      const result = await bridge.commands.execute(command, options);
      if (!['bridge_reported', 'unchanged'].includes(result.status)) {
        throw new OpenFirenetError(
          options?.schedule && result.status === 'partially_reported'
            ? 'schedule_partial'
            : 'unconfirmed',
          'The bridge has not reported the requested setting.',
        );
      }
      return result;
    } catch (error) {
      if (!(error instanceof OpenFirenetError)) this.error(error);
      const key = [
        'invalid_command',
        'unsupported_command',
        'stove_not_ready',
        'unconfirmed',
        'not_accepted',
        'busy',
        'schedule_slot',
        'schedule_overlap',
        'schedule_partial',
        'password_required',
        'password_throttled',
      ].includes(error.code)
        ? error.code
        : 'connection';
      throw new Error(this.homey.__(`errors.${key}`), { cause: error });
    }
  }

  bridgeSnapshot() {
    return this.homey.app.bridges.get(this.getData().id)?.coordinator.snapshot;
  }

  async onObservation(snapshot) {
    this.#pending = snapshot;
    if (this.#updating) return;
    this.#updating = true;
    try {
      while (this.#pending) {
        const observed = this.#pending;
        this.#pending = null;
        for (const [id, value] of Object.entries(stoveCapabilities(observed))) {
          const next = value ?? null;
          if ((this.getCapabilityValue(id) ?? null) !== next)
            await this.setCapabilityValue(id, next);
        }
        const available = observed.fresh && observed.stoveConnected === true;
        if (available && !this.getAvailable()) await this.setAvailable();
        if (
          !available &&
          ['password_required', 'password_throttled'].includes(
            observed.errorCode,
          )
        )
          await this.setUnavailable(
            this.homey.__(`errors.${observed.errorCode}`),
          );
        else if (!available && this.getAvailable())
          await this.setUnavailable(this.homey.__('errors.connection'));
      }
    } finally {
      this.#updating = false;
    }
  }
}

module.exports = StoveDevice;
