const { isDeepStrictEqual } = require('node:util');
const timers = require('node:timers');
const { normalizeState } = require('./normalize-state');
const { OpenFirenetError } = require('./open-firenet-error');

const DEFAULT_POLL_INTERVAL_MS = 2000;
const MIN_POLL_INTERVAL_MS = 1000;
const MAX_POLL_INTERVAL_MS = 60000;
const MAX_BACKOFF_MS = 60000;
const MIN_FRESHNESS_MS = 10000;
const BACKOFF_JITTER = 0.25;
const INITIAL_OBSERVATION = Object.freeze({
  bridgeReachabilityChange: null,
  stoveConnectionChange: null,
  previousLinkedState: null,
});

function validatePollInterval(intervalMs) {
  if (
    !Number.isInteger(intervalMs) ||
    intervalMs < MIN_POLL_INTERVAL_MS ||
    intervalMs > MAX_POLL_INTERVAL_MS
  ) {
    throw new RangeError('Polling interval must be between 1000 and 60000 ms.');
  }
}

function freezeObservation(value) {
  for (const child of Object.values(value)) {
    if (child && typeof child === 'object') freezeObservation(child);
  }
  return Object.freeze(value);
}

function confirmedChange(previous, next) {
  return previous !== null && next !== null && previous !== next ? next : null;
}

class BridgeCoordinator {
  #client;
  #expectedMac;
  #interval;
  #reportError;
  #random;
  #listeners = new Set();
  #request = null;
  #write = null;
  #pollTimer;
  #freshnessTimer;
  #failureCount = 0;
  #running = false;
  #disposed = false;
  #generation = 0;
  #snapshot = Object.freeze({
    state: null,
    observedAt: null,
    validUntil: null,
    fresh: false,
    bridgeReachable: null,
    stoveConnected: null,
    errorCode: null,
  });

  constructor(
    client,
    {
      expectedMac,
      pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
      reportError = (error) => globalThis.console.error(error),
      random = Math.random,
    } = {},
  ) {
    validatePollInterval(pollIntervalMs);
    this.#client = client;
    this.#expectedMac = expectedMac;
    this.#interval = pollIntervalMs;
    this.#reportError = reportError;
    this.#random = random;
  }

  get snapshot() {
    const snapshot = this.#snapshot;
    if (snapshot.fresh && Date.now() >= snapshot.validUntil) {
      return Object.freeze({ ...snapshot, fresh: false, stoveConnected: null });
    }
    return snapshot;
  }

  subscribe(listener) {
    if (this.#disposed) throw this.#cancelled();
    this.#listeners.add(listener);
    const snapshot = this.snapshot;
    if (snapshot.observedAt !== null || snapshot.bridgeReachable !== null)
      this.#notify(listener, snapshot, INITIAL_OBSERVATION);
    return () => this.#listeners.delete(listener);
  }

  start() {
    if (this.#disposed) throw this.#cancelled();
    if (this.#running) return;
    this.#running = true;
    this.#poll();
  }

  setPollInterval(intervalMs) {
    validatePollInterval(intervalMs);
    if (intervalMs === this.#interval) return;
    this.#interval = intervalMs;
    this.#schedulePoll();
  }

  stop() {
    this.#generation++;
    this.#running = false;
    timers.clearTimeout(this.#pollTimer);
    timers.clearTimeout(this.#freshnessTimer);
    this.#request?.controller.abort();
    this.#write?.controller.abort(this.#cancelled());
    this.#failureCount = 0;
    this.#publish({
      ...this.#snapshot,
      fresh: false,
      bridgeReachable: null,
      stoveConnected: null,
      errorCode: null,
    });
  }

  dispose() {
    this.#disposed = true;
    this.#listeners.clear();
    this.stop();
  }

  refresh() {
    if (this.#disposed) return Promise.reject(this.#cancelled());
    const generation = this.#generation;
    if (this.#write) {
      return this.#write.finished.then(() => {
        if (generation !== this.#generation) throw this.#cancelled();
        return this.refresh();
      });
    }
    if (this.#request) {
      const { controller, result } = this.#request;
      if (!controller.signal.aborted) return result;
      return result.catch((error) => {
        if (
          !(error instanceof OpenFirenetError) ||
          error.code !== 'cancelled'
        ) {
          throw error;
        }
        if (generation !== this.#generation) throw this.#cancelled();
        return this.refresh();
      });
    }

    timers.clearTimeout(this.#pollTimer);
    const controller = new globalThis.AbortController();
    const result = Promise.resolve()
      .then(() => this.#readState(controller.signal))
      .finally(() => {
        this.#request = null;
        this.#schedulePoll();
      });
    this.#request = { controller, result };
    return result;
  }

  async write(dispatch) {
    if (this.#disposed) throw this.#cancelled();
    if (this.#write)
      throw new OpenFirenetError('busy', 'Bridge write in progress.');

    timers.clearTimeout(this.#pollTimer);
    const controller = new globalThis.AbortController();
    const { promise: finished, resolve } = Promise.withResolvers();
    this.#write = { controller, finished };
    try {
      await this.#request?.result;
      if (controller.signal.aborted) throw this.#cancelled();
      const result = await dispatch(this.snapshot, controller.signal);
      if (controller.signal.aborted) throw this.#cancelled();
      return result;
    } finally {
      this.#write = null;
      resolve();
      this.#schedulePoll();
    }
  }

  #cancelled() {
    return new OpenFirenetError('cancelled', 'Bridge monitoring was stopped.');
  }

  #poll() {
    this.refresh().catch((error) => {
      if (!(error instanceof OpenFirenetError)) this.#reportError(error);
    });
  }

  #schedulePoll() {
    timers.clearTimeout(this.#pollTimer);
    if (!this.#running || this.#request || this.#write) return;

    let delay = this.#interval;
    if (this.#failureCount > 0) {
      const backoff = this.#interval * 2 ** this.#failureCount;
      const base = Math.min(backoff, MAX_BACKOFF_MS / (1 + BACKOFF_JITTER));
      delay = Math.max(
        delay,
        Math.round(base * (1 + BACKOFF_JITTER * this.#random())),
      );
    }
    this.#pollTimer = timers.setTimeout(() => this.#poll(), delay);
  }

  async #readState(signal) {
    try {
      if (signal.aborted) throw this.#cancelled();
      const raw = await this.#client.fetchState({ signal });
      if (signal.aborted) throw this.#cancelled();
      let state = normalizeState(raw);
      if (this.#expectedMac && state.bridge.mac !== this.#expectedMac) {
        throw new OpenFirenetError(
          'identity_mismatch',
          'The bridge did not report the paired identity.',
        );
      }
      const previous = this.snapshot;
      state = isDeepStrictEqual(state, previous.state)
        ? previous.state
        : freezeObservation(state);
      this.#failureCount = 0;
      const observedAt = Date.now();
      const freshnessMs = Math.max(MIN_FRESHNESS_MS, this.#interval * 2);
      const next = {
        state,
        observedAt,
        validUntil: observedAt + freshnessMs,
        fresh: true,
        bridgeReachable: true,
        stoveConnected: state.stove.connected,
        errorCode: null,
      };
      timers.clearTimeout(this.#freshnessTimer);
      this.#freshnessTimer = timers.setTimeout(() => {
        this.#publish({
          ...this.#snapshot,
          fresh: false,
          stoveConnected: null,
        });
      }, freshnessMs);
      this.#publish(next, previous);
      return this.#snapshot;
    } catch (error) {
      if (signal.aborted) throw this.#cancelled();
      if (!(error instanceof OpenFirenetError)) throw error;
      this.#failureCount = Math.min(this.#failureCount + 1, 16);
      timers.clearTimeout(this.#freshnessTimer);
      this.#publish({
        ...this.#snapshot,
        fresh: false,
        bridgeReachable: false,
        stoveConnected: null,
        errorCode: error.code,
      });
      throw error;
    }
  }

  #publish(next, previous = this.#snapshot) {
    this.#snapshot = Object.freeze(next);
    if (
      previous.state === next.state &&
      previous.fresh === next.fresh &&
      previous.bridgeReachable === next.bridgeReachable &&
      previous.stoveConnected === next.stoveConnected &&
      previous.errorCode === next.errorCode
    ) {
      return;
    }
    const event = Object.freeze({
      bridgeReachabilityChange: confirmedChange(
        previous.bridgeReachable,
        next.bridgeReachable,
      ),
      stoveConnectionChange:
        previous.fresh && next.fresh
          ? confirmedChange(previous.stoveConnected, next.stoveConnected)
          : null,
      previousLinkedState:
        previous.fresh &&
        previous.stoveConnected === true &&
        next.stoveConnected === true
          ? previous.state
          : null,
    });
    const snapshot = this.#snapshot;
    for (const listener of [...this.#listeners]) {
      if (this.#snapshot !== snapshot) break;
      if (this.#listeners.has(listener))
        this.#notify(listener, snapshot, event);
    }
  }

  #notify(listener, snapshot, event) {
    try {
      Promise.resolve(listener(snapshot, event)).catch(this.#reportError);
    } catch (error) {
      this.#reportError(error);
    }
  }
}

module.exports = {
  BridgeCoordinator,
  DEFAULT_POLL_INTERVAL_MS,
  validatePollInterval,
};
