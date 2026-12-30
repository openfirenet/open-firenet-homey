import {
  BridgeCoordinator,
  validatePollInterval,
  type BridgeListener,
} from './bridge-coordinator';
import { BridgeCommands } from './bridge-commands';
import { normalizeState } from './normalize-state';
import { isNewerBridgeFirmware } from './stove-compatibility';
import { OpenFirenetClient } from './open-firenet-client';
import { OpenFirenetError } from './open-firenet-error';

interface VerifyOptions {
  expectedMac?: string;
  signal?: AbortSignal;
  password?: string;
}

interface ConnectionOptions {
  address: string;
  interval?: number;
  password?: string;
}

interface ActiveConnection extends ConnectionOptions {
  coordinator: BridgeCoordinator;
  commands: BridgeCommands;
}

interface BridgeEntry extends ActiveConnection {
  repairing?: boolean;
  listeners: Map<symbol, { listener: BridgeListener; unsubscribe: () => void }>;
}

type CreateClient = (
  address: string,
  options: { password?: string },
) => Pick<
  OpenFirenetClient,
  'fetchState' | 'fetchSchedule' | 'postControls' | 'postSchedule'
>;

interface RegistryOptions {
  createClient?: CreateClient;
  reportError?: (error: unknown) => void;
  reportUnverifiedFirmware?: (version: string) => void;
}

export class BridgeRegistry {
  #bridges = new Map<string, BridgeEntry>();
  #warnedFirmware = new Map<string, Set<string>>();
  #disposed = false;
  #lifetime = new globalThis.AbortController();
  readonly createClient: CreateClient;
  readonly reportError?: (error: unknown) => void;
  readonly reportUnverifiedFirmware?: (version: string) => void;

  constructor({
    createClient = (address, options) =>
      new OpenFirenetClient(address, options),
    reportError,
    reportUnverifiedFirmware,
  }: RegistryOptions = {}) {
    this.createClient = createClient;
    this.reportError = reportError;
    this.reportUnverifiedFirmware = reportUnverifiedFirmware;
  }

  async verify(
    address: string,
    { expectedMac, signal, password }: VerifyOptions = {},
  ) {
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

  attach(mac: string, connection: ConnectionOptions, listener: BridgeListener) {
    if (this.#disposed)
      throw new OpenFirenetError('cancelled', 'The app is shutting down.');
    let entry = this.#bridges.get(mac);
    if (!entry) {
      entry = { ...this.#connect(mac, connection), listeners: new Map() };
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

  get(mac: string) {
    const entry = this.#bridges.get(mac);
    return (
      entry && { coordinator: entry.coordinator, commands: entry.commands }
    );
  }

  setInterval(mac: string, interval: number) {
    validatePollInterval(interval);
    const entry = this.#bridges.get(mac);
    if (!entry) return;
    entry.interval = interval;
    entry.coordinator.setPollInterval(interval);
  }

  async repair(
    mac: string,
    address: string,
    {
      persist,
      signal,
      password,
    }: VerifyOptions & { persist: (address: string) => Promise<unknown> },
  ) {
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
      const replacement = this.#connect(mac, {
        address,
        password,
        interval: entry.interval,
      });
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
      if (
        entry.interval !== undefined &&
        entry.interval !== replacement.interval
      )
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

  #connect(mac: string, entry: ConnectionOptions): ActiveConnection {
    const client = this.createClient(entry.address, {
      password: entry.password,
    });
    const coordinator = new BridgeCoordinator(client, {
      expectedMac: mac,
      pollIntervalMs: entry.interval,
      reportError: this.reportError,
    });
    const commands = new BridgeCommands(client, coordinator, mac);
    coordinator.subscribe(
      ({
        state,
        fresh,
      }: {
        state: ReturnType<typeof normalizeState> | null;
        fresh: boolean;
      }) => {
        const version = state?.bridge.firmwareVersion;
        if (
          !fresh ||
          typeof version !== 'string' ||
          !isNewerBridgeFirmware(version)
        )
          return;
        const warned = this.#warnedFirmware.get(mac) ?? new Set<string>();
        if (warned.has(version)) return;
        warned.add(version);
        this.#warnedFirmware.set(mac, warned);
        this.reportUnverifiedFirmware?.(version);
      },
    );
    return { ...entry, coordinator, commands };
  }

  #disconnect(entry: ActiveConnection) {
    entry.commands.dispose();
    entry.coordinator.dispose();
  }
}
