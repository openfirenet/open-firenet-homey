import Homey = require('homey');
import type OpenFirenetApp = require('../../app');
import { OpenFirenetError } from '../../lib/open-firenet-error';

type PairSession = Parameters<Homey.Driver['onPair']>[0];

interface BridgeRepairDevice {
  getData(): { id: string };
  saveBridgeConnection(address: string, password: string): Promise<void>;
}

class StoveDriver extends Homey.Driver {
  declare homey: Homey.Driver['homey'] & { app: OpenFirenetApp };

  async onPair(session: PairSession) {
    this.bindAddress(session, async (address, signal, password) => {
      const { bridge, stove } = await this.homey.app.bridges.verify(address, {
        signal,
        password,
      });
      if (
        this.getDevices().some((device) => device.getData().id === bridge.mac)
      ) {
        throw new OpenFirenetError(
          'duplicate_bridge',
          'This bridge is already paired.',
        );
      }
      return {
        name:
          [stove.brand, stove.modelName].filter(Boolean).join(' ') ||
          this.homey.__('stove.name'),
        data: { id: bridge.mac },
        store: { address },
        settings: { bridge_password: password },
      };
    });
  }

  async onRepair(session: PairSession, device?: Homey.Device) {
    if (!device) throw new Error(this.homey.__('errors.connection'));
    const repairDevice = this.#repairDevice(device);
    this.bindAddress(session, async (address, signal, password) => {
      await this.homey.app.bridges.repair(repairDevice.getData().id, address, {
        persist: (value) => repairDevice.saveBridgeConnection(value, password),
        signal,
        password,
      });
    });
  }

  #repairDevice(device: Homey.Device): BridgeRepairDevice {
    const data: unknown = device.getData();
    if (
      !data ||
      typeof data !== 'object' ||
      !('id' in data) ||
      typeof data.id !== 'string' ||
      !('saveBridgeConnection' in device) ||
      typeof device.saveBridgeConnection !== 'function'
    )
      throw new Error(this.homey.__('errors.connection'));
    const id = data.id;
    const save = device.saveBridgeConnection;
    return {
      getData: () => ({ id }),
      saveBridgeConnection: async (address, password) => {
        await save.call(device, address, password);
      },
    };
  }

  bindAddress(
    session: PairSession,
    submit: (
      address: string,
      signal: AbortSignal,
      password: string,
    ) => Promise<unknown>,
  ) {
    const lifetime = new globalThis.AbortController();
    let pending = false;
    session.setHandler('disconnect', () => lifetime.abort());
    session.setHandler('address', async (value: unknown) => {
      if (pending) throw new Error(this.homey.__('errors.busy'));
      pending = true;
      try {
        const data = value && typeof value === 'object' ? value : {};
        const address =
          typeof value === 'string'
            ? value
            : 'address' in data
              ? data.address
              : undefined;
        const password =
          typeof value === 'string'
            ? ''
            : 'password' in data
              ? data.password
              : undefined;
        if (typeof password !== 'string' || password.includes('\0'))
          throw new OpenFirenetError(
            'password_required',
            'Invalid bridge password.',
          );
        if (typeof address !== 'string')
          throw new OpenFirenetError(
            'invalid_endpoint',
            'Bridge address is required.',
          );
        return await submit(address.trim(), lifetime.signal, password);
      } catch (error) {
        if (!(error instanceof OpenFirenetError)) this.error(error);
        const messages = [
          'invalid_endpoint',
          'incompatible_api',
          'missing_identity',
          'identity_mismatch',
          'duplicate_bridge',
          'hostname_refused',
          'origin_refused',
          'password_required',
          'password_throttled',
          'busy',
        ];
        throw new Error(
          this.homey.__(
            `errors.${error instanceof OpenFirenetError && messages.includes(error.code) ? error.code : 'connection'}`,
          ),
          { cause: error },
        );
      } finally {
        pending = false;
      }
    });
  }
}

export = StoveDriver;
