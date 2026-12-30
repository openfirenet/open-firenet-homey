import Homey = require('homey');
import type OpenFirenetApp = require('../../app');
import { commandKeys, stoveCapabilities } from './capabilities';
import { OpenFirenetError } from '../../lib/open-firenet-error';
import { triggerStoveFlows } from './flows';
import type { CommandOptions } from '../../lib/bridge-commands';
import {
  DEFAULT_POLL_INTERVAL_MS,
  validatePollInterval,
  type BridgeSnapshot,
} from '../../lib/bridge-coordinator';

class StoveDevice extends Homey.Device {
  declare homey: Homey.Device['homey'] & { app: OpenFirenetApp };
  detach?: () => void;
  #updating = false;
  #pending: BridgeSnapshot | null = null;

  bridgeMac(): string {
    const data: unknown = this.getData();
    if (
      data &&
      typeof data === 'object' &&
      'id' in data &&
      typeof data.id === 'string'
    )
      return data.id;
    throw new Error(this.homey.__('errors.missing_identity'));
  }

  async onInit() {
    const legacy: unknown = this.getStoreValue('connection');
    if (
      legacy &&
      typeof legacy === 'object' &&
      'address' in legacy &&
      typeof legacy.address === 'string'
    ) {
      const password =
        'password' in legacy && typeof legacy.password === 'string'
          ? legacy.password
          : '';
      await this.saveBridgeConnection(legacy.address, password);
      await this.unsetStoreValue('connection');
    }
    const interval: unknown =
      this.getSetting('poll_interval') ?? DEFAULT_POLL_INTERVAL_MS;
    validatePollInterval(interval);
    await this.setUnavailable(this.homey.__('errors.connection'));
    for (const [capability, key] of Object.entries(commandKeys)) {
      this.registerCapabilityListener(capability, async (value: unknown) => {
        await this.sendCommand({ [key]: value });
      });
    }
    this.detach = this.homey.app.bridges.attach(
      this.bridgeMac(),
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
      fans.flatMap((fan) => {
        const data: unknown = fan.getData();
        return data &&
          typeof data === 'object' &&
          'mac' in data &&
          data.mac === this.bridgeMac() &&
          'parentRemoved' in fan &&
          typeof fan.parentRemoved === 'function'
          ? [fan.parentRemoved()]
          : [];
      }),
    );
  }

  bridgeConnection() {
    const address: unknown = this.getStoreValue('address');
    const password: unknown = this.getSetting('bridge_password');
    if (typeof address !== 'string')
      throw new Error(this.homey.__('errors.invalid_endpoint'));
    return {
      address,
      password: typeof password === 'string' ? password : '',
    };
  }

  async saveBridgeConnection(address: string, password: string) {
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

  async onSettings({
    newSettings,
    changedKeys,
  }: Parameters<Homey.Device['onSettings']>[0]) {
    const bridges = this.homey.app.bridges;
    const mac = this.bridgeMac();
    const intervalChanged = changedKeys.includes('poll_interval');
    const interval: unknown = newSettings.poll_interval;
    if (intervalChanged) {
      try {
        validatePollInterval(interval);
      } catch {
        throw new Error(this.homey.__('errors.poll_interval'));
      }
    }
    if (changedKeys.includes('bridge_password')) {
      const password: unknown = newSettings.bridge_password;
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
        const key =
          error instanceof OpenFirenetError && messages.includes(error.code)
            ? error.code
            : 'connection';
        throw new Error(this.homey.__(`errors.${key}`), {
          // SDK errors may include submitted settings.
          cause: error instanceof OpenFirenetError ? error : undefined,
        });
      }
    }
    if (intervalChanged && typeof interval === 'number')
      bridges.setInterval(mac, interval);
  }

  async sendCommand(command: unknown, options?: CommandOptions) {
    const bridge = this.homey.app.bridges.get(this.bridgeMac());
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
      const key =
        error instanceof OpenFirenetError &&
        [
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
    return this.homey.app.bridges.get(this.bridgeMac())?.coordinator.snapshot;
  }

  async onObservation(snapshot: BridgeSnapshot) {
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
            observed.errorCode ?? '',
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

export = StoveDevice;
