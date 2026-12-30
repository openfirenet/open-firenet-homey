const Homey = require('homey');
const { OpenFirenetError } = require('../../lib/open-firenet-error');

class StoveDriver extends Homey.Driver {
  onPair(session) {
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
        store: {
          address,
          ...(password && { connection: { address, password } }),
        },
      };
    });
  }

  onRepair(session, device) {
    this.bindAddress(session, async (address, signal, password) => {
      await this.homey.app.bridges.repair(device.getData().id, address, {
        persist: (value) =>
          device.setStoreValue('connection', { address: value, password }),
        signal,
        password,
      });
    });
  }

  bindAddress(session, submit) {
    const lifetime = new globalThis.AbortController();
    let pending = false;
    session.setHandler('disconnect', () => lifetime.abort());
    session.setHandler('address', async (value) => {
      if (pending) throw new Error(this.homey.__('errors.busy'));
      pending = true;
      try {
        const address = typeof value === 'string' ? value : value?.address;
        const password = typeof value === 'string' ? '' : value?.password;
        if (typeof password !== 'string' || password.includes('\0'))
          throw new OpenFirenetError(
            'password_required',
            'Invalid bridge password.',
          );
        return await submit(
          typeof address === 'string' ? address.trim() : address,
          lifetime.signal,
          password,
        );
      } catch (error) {
        if (!(error instanceof OpenFirenetError)) this.error(error);
        const messages = [
          'invalid_endpoint',
          'incompatible_api',
          'missing_identity',
          'identity_mismatch',
          'duplicate_bridge',
          'hostname_refused',
          'password_required',
          'password_throttled',
          'busy',
        ];
        throw new Error(
          this.homey.__(
            `errors.${messages.includes(error.code) ? error.code : 'connection'}`,
          ),
          { cause: error },
        );
      } finally {
        pending = false;
      }
    });
  }
}

module.exports = StoveDriver;
