const {
  BridgeCoordinator,
  validatePollInterval,
} = require('./bridge-coordinator');
const { BridgeCommands } = require('./bridge-commands');
const { normalizeState } = require('./normalize-state');
const { isNewerBridgeFirmware } = require('./stove-compatibility');
const {
  OpenFirenetClient,
  OpenFirenetError,
} = require('./open-firenet-client');

class BridgeRegistry {
  #bridges = new Map();
  #warnedFirmware = new Map();
  #disposed = false;
  #lifetime = new globalThis.AbortController();

  constructor({
    createClient = (address, options) =>
      new OpenFirenetClient(address, options),
    reportError,
    reportUnverifiedFirmware,
  } = {}) {
    this.createClient = createClient;
    this.reportError = reportError;
    this.reportUnverifiedFirmware = reportUnverifiedFirmware;
  }

  async verify(address, { expectedMac, signal, password } = {}) {
    const lifetime = this.#lifetime.signal;
    const requestSignal = signal
      ? globalThis.AbortSignal.any([lifetime, signal])
      : lifetime;
    requestSignal.throwIfAborted();
    const state = normalizeState(
      await this.createClient(address, { password }).fetchState({
        signal: requestSignal,
      }),
    );
    requestSignal.throwIfAborted();
    if (!state.bridge.mac)
      throw new OpenFirenetError(
        'missing_identity',
        'The bridge did not report a valid MAC address.',
      );
    if (expectedMac && state.bridge.mac !== expectedMac) {
      throw new OpenFirenetError(
        'identity_mismatch',
        'The address belongs to a different bridge.',
      );
    }
    return state;
  }

  attach(mac, { address, interval, password }, listener) {
    if (this.#disposed)
      throw new OpenFirenetError('cancelled', 'The app is shutting down.');
    let entry = this.#bridges.get(mac);
    if (!entry) {
      entry = { address, interval, password, listeners: new Map() };
      this.#connect(mac, entry);
      this.#bridges.set(mac, entry);
    }
    const key = Symbol();
    entry.listeners.set(key, {
      listener,
      unsubscribe: entry.coordinator.subscribe(listener),
    });
    entry.coordinator.start();
    return () => {
      const subscription = entry.listeners.get(key);
      if (!subscription) return;
      subscription.unsubscribe();
      entry.listeners.delete(key);
      if (entry.listeners.size) return;
      this.#disconnect(entry);
      this.#bridges.delete(mac);
    };
  }

  get(mac) {
    const entry = this.#bridges.get(mac);
    return (
      entry && { coordinator: entry.coordinator, commands: entry.commands }
    );
  }

  setInterval(mac, interval) {
    validatePollInterval(interval);
    const entry = this.#bridges.get(mac);
    if (!entry) return;
    entry.interval = interval;
    entry.coordinator.setPollInterval(interval);
  }

  async repair(mac, address, { persist, signal, password } = {}) {
    const entry = this.#bridges.get(mac);
    if (!entry || entry.repairing)
      throw new OpenFirenetError(
        'busy',
        'Bridge connection is unavailable for repair.',
      );
    entry.repairing = true;
    try {
      await this.verify(address, { expectedMac: mac, signal, password });
      signal?.throwIfAborted();
      if (this.#bridges.get(mac) !== entry)
        throw new OpenFirenetError('cancelled', 'The bridge was detached.');
      const replacement = { address, password, interval: entry.interval };
      this.#connect(mac, replacement);
      try {
        await persist(address);
      } catch (error) {
        this.#disconnect(replacement);
        throw error;
      }
      if (this.#bridges.get(mac) !== entry) {
        this.#disconnect(replacement);
        return;
      }
      this.#disconnect(entry);
      if (entry.interval !== replacement.interval)
        replacement.coordinator.setPollInterval(entry.interval);
      Object.assign(entry, replacement, { interval: entry.interval });
      for (const subscription of entry.listeners.values()) {
        subscription.unsubscribe = entry.coordinator.subscribe(
          subscription.listener,
        );
      }
      entry.coordinator.start();
    } finally {
      entry.repairing = false;
    }
  }

  dispose() {
    this.#disposed = true;
    this.#lifetime.abort(
      new OpenFirenetError('cancelled', 'The app is shutting down.'),
    );
    for (const entry of this.#bridges.values()) {
      this.#disconnect(entry);
      entry.listeners.clear();
    }
    this.#bridges.clear();
  }

  #connect(mac, entry) {
    const client = this.createClient(entry.address, {
      password: entry.password,
    });
    entry.coordinator = new BridgeCoordinator(client, {
      expectedMac: mac,
      pollIntervalMs: entry.interval,
      reportError: this.reportError,
    });
    entry.commands = new BridgeCommands(client, entry.coordinator, mac);
    entry.coordinator.subscribe(({ state, fresh }) => {
      const version = state?.bridge.firmwareVersion;
      if (!fresh || !isNewerBridgeFirmware(version)) return;
      const warned = this.#warnedFirmware.get(mac) ?? new Set();
      if (warned.has(version)) return;
      warned.add(version);
      this.#warnedFirmware.set(mac, warned);
      this.reportUnverifiedFirmware?.(version);
    });
  }

  #disconnect(entry) {
    entry.commands.dispose();
    entry.coordinator.dispose();
  }
}

module.exports = { BridgeRegistry };
