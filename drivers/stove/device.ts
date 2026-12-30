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
    await this.migrateBridgeConnection();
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

  #storedConnection(key: string) {
    const value: unknown = this.getStoreValue(key);
    if (
      !value ||
      typeof value !== 'object' ||
      !('address' in value) ||
      typeof value.address !== 'string'
    )
      return null;
    return {
      address: value.address,
      password:
        'password' in value && typeof value.password === 'string'
          ? value.password
          : '',
    };
  }

  async migrateBridgeConnection() {
    const password: unknown = this.getSetting('bridge_password');
    const legacy = this.#storedConnection('connection');
    if (!this.#storedConnection('bridge_connection')) {
      const { address, password: credential } = this.bridgeConnection();
      await this.saveBridgeConnection(address, credential);
    }
    if (typeof password === 'string' && password) {
      try {
        await this.setSettings({ bridge_password: '' });
      } catch {
        this.error(
          new Error('Unable to clear the migrated bridge password setting.'),
        );
      }
    }
    if (legacy) await this.unsetStoreValue('connection');
    if (typeof this.getStoreValue('address') === 'string')
      await this.unsetStoreValue('address');
  }

  bridgeConnection() {
    const connection = this.#storedConnection('bridge_connection');
    if (connection) return connection;
    const legacy = this.#storedConnection('connection');
    const address: unknown = this.getStoreValue('address') ?? legacy?.address;
    const password: unknown = this.getSetting('bridge_password');
    if (typeof address !== 'string')
      throw new Error(this.homey.__('errors.invalid_endpoint'));
    return {
      address,
      password:
        typeof password === 'string' && password
          ? password
          : (legacy?.password ?? ''),
    };
  }

  async saveBridgeConnection(address: string, password: string) {
    try {
      await this.setStoreValue('bridge_connection', { address, password });
    } catch {
      throw new OpenFirenetError(
        'connection',
        'Unable to save the bridge connection.',
      );
    }
  }

  async onSettings({
    newSettings,
    changedKeys,
  }: Parameters<Homey.Device['onSettings']>[0]) {
    if (changedKeys.includes('bridge_password'))
      throw new Error(this.homey.__('errors.password_legacy_setting'));
    if (!changedKeys.includes('poll_interval')) return;
    const interval: unknown = newSettings.poll_interval;
    try {
      validatePollInterval(interval);
    } catch {
      throw new Error(this.homey.__('errors.poll_interval'));
    }
    if (typeof interval === 'number')
      this.homey.app.bridges.setInterval(this.bridgeMac(), interval);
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
