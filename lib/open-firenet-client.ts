import { isIP } from 'node:net';
import timers = require('node:timers');
import { URL } from 'node:url';
import { TextDecoder } from 'node:util';
import { commandEntries, SCHEDULE_SLOT } from './command-values';
import { OpenFirenetError } from './open-firenet-error';
import { BridgeDigest } from './bridge-digest';

type ResponseFields = Record<string, unknown>;
interface ScheduleResponse extends ResponseFields {
  slots: ResponseFields;
}
type EndpointPath =
  '/api/state' | '/api/controls' | '/api/schedule' | '/api/version';
interface RequestOptions {
  signal?: AbortSignal;
}

export { OpenFirenetError };

const DEFAULT_TIMEOUT_MS = 5000;
const MAX_TIMEOUT_MS = 2_147_483_647;
const MAX_RESPONSE_BYTES = 32 * 1024;
const ENDPOINT_PATTERN =
  /^(?:http:\/\/)?(\[[\da-f:.]+\]|[a-z\d.-]+)(?::(\d{1,5}))?\/?$/i;
const HOST_LABEL = /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i;
const PRODUCT_NAME = /^open[ -]firenet$/i;
const HTTP_DATE = /^[a-z]{3}, \d{2} [a-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/i;

function invalidEndpoint() {
  return new OpenFirenetError(
    'invalid_endpoint',
    'Enter an HTTP bridge address without credentials, a path, a query or a fragment.',
  );
}

function bridgeOrigin(endpoint: unknown) {
  if (typeof endpoint !== 'string' || endpoint !== endpoint.trim()) {
    throw invalidEndpoint();
  }

  const address = isIP(endpoint) === 6 ? `[${endpoint}]` : endpoint;
  const match = ENDPOINT_PATTERN.exec(address);
  if (!match) throw invalidEndpoint();

  const [, host, port] = match;
  if (!host) throw invalidEndpoint();
  if (port && (Number(port) < 1 || Number(port) > 65535))
    throw invalidEndpoint();

  const ipv6 = host.startsWith('[');
  if (ipv6) {
    if (isIP(host.slice(1, -1)) !== 6) throw invalidEndpoint();
  } else if (
    host.length > 253 ||
    !host.split('.').every((label) => HOST_LABEL.test(label))
  ) {
    throw invalidEndpoint();
  }

  const url = URL.parse(`http://${host}${port ? `:${port}` : ''}`);
  if (!url || (!ipv6 && url.hostname !== host.toLowerCase())) {
    throw invalidEndpoint();
  }
  return url.origin;
}

function isRecord(value: unknown): value is ResponseFields {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isState(payload: ResponseFields) {
  return ['device', 'stove', 'sensors', 'controls'].every((field) =>
    isRecord(payload[field]),
  );
}

function isControls(payload: ResponseFields) {
  return (
    (typeof payload.on === 'boolean' ||
      payload.onOff === 0 ||
      payload.onOff === 1) &&
    (isText(payload.mode) ||
      Number.isSafeInteger(payload.mode_code) ||
      Number.isSafeInteger(payload.operatingMode)) &&
    (Number.isFinite(payload.target_temperature) ||
      Number.isSafeInteger(payload.tempRoomTarget)) &&
    (Number.isSafeInteger(payload.power_percent) ||
      Number.isSafeInteger(payload.heatingPower))
  );
}

function isSchedule(payload: ResponseFields): payload is ScheduleResponse {
  if (payload.ok !== true || !isRecord(payload.slots)) return false;
  const slots = Object.entries(payload.slots).filter(([key]) =>
    SCHEDULE_SLOT.test(key),
  );
  return (
    slots.length > 0 && slots.every(([, value]) => Number.isSafeInteger(value))
  );
}

function isVersion(payload: ResponseFields) {
  return isText(payload.app) && isText(payload.version);
}

async function readJson(
  response: Response,
  path: EndpointPath,
): Promise<unknown> {
  if (!response.body) throw new SyntaxError('Expected a JSON response body.');

  const decoder = new TextDecoder();
  let bytesRead = 0;
  let json = '';
  for await (const chunk of response.body) {
    bytesRead += chunk.byteLength;
    if (bytesRead > MAX_RESPONSE_BYTES) {
      throw new OpenFirenetError(
        'response_too_large',
        `Bridge response for ${path} exceeded ${MAX_RESPONSE_BYTES} bytes.`,
        { status: response.status },
      );
    }
    json += decoder.decode(chunk, { stream: true });
  }
  return JSON.parse(json + decoder.decode());
}

function parseRetryAfter(value: string | null) {
  if (value === null) return null;
  if (/^\d+$/.test(value)) {
    const milliseconds = Number(value) * 1000;
    return Number.isSafeInteger(milliseconds) ? milliseconds : null;
  }
  if (!HTTP_DATE.test(value)) return null;

  const date = new Date(value);
  return date.toUTCString() === value
    ? Math.max(0, date.getTime() - Date.now())
    : null;
}

function httpError(response: Response, body: unknown) {
  const payload = isRecord(body) ? body : undefined;
  const { status } = response;
  if (status === 401 && payload?.error === 'password_required')
    return new OpenFirenetError(
      'password_required',
      'Bridge password required or refused.',
      { status },
    );
  if (status === 429 && payload?.error === 'too_many_attempts')
    return new OpenFirenetError(
      'password_throttled',
      'The bridge is limiting authentication attempts.',
      { status },
    );
  if (status === 403 && payload?.refused === 'host') {
    return new OpenFirenetError(
      'hostname_refused',
      'The bridge refused the configured hostname. Check its Access settings.',
      {
        status,
        protocolError: 'host',
      },
    );
  }
  if (status === 403 && payload?.refused === 'origin') {
    return new OpenFirenetError(
      'origin_refused',
      'The bridge refused the request origin.',
      {
        status,
        protocolError: 'origin',
      },
    );
  }
  if (status === 503 && payload?.error === 'stove_not_ready') {
    return new OpenFirenetError(
      'stove_not_ready',
      'The bridge reports that the stove is not ready.',
      {
        status,
        protocolError: 'stove_not_ready',
        retryAfterMs: parseRetryAfter(response.headers.get('Retry-After')),
      },
    );
  }
  if (status === 422 && payload?.error === 'not_accepted') {
    return new OpenFirenetError(
      'not_accepted',
      'The bridge accepted no writes.',
      {
        status,
        protocolError: 'not_accepted',
      },
    );
  }
  return new OpenFirenetError(
    'unexpected_http_status',
    `Bridge returned unexpected HTTP status ${status}.`,
    { status },
  );
}

export class OpenFirenetClient {
  #origin;
  #timeoutMs;
  #digest?: BridgeDigest;

  constructor(
    endpoint: unknown,
    {
      timeoutMs = DEFAULT_TIMEOUT_MS,
      password,
    }: { timeoutMs?: unknown; password?: string } = {},
  ) {
    this.#origin = bridgeOrigin(endpoint);
    if (password) this.#digest = new BridgeDigest(password);
    if (
      typeof timeoutMs !== 'number' ||
      !Number.isInteger(timeoutMs) ||
      timeoutMs < 1 ||
      timeoutMs > MAX_TIMEOUT_MS
    ) {
      throw new RangeError(
        'Bridge request timeout must be a positive millisecond interval supported by Node.js.',
      );
    }
    this.#timeoutMs = timeoutMs;
  }

  fetchState(options?: RequestOptions) {
    return this.#read('/api/state', isState, options);
  }

  fetchControls(options?: RequestOptions) {
    return this.#read('/api/controls', isControls, options);
  }

  async fetchSchedule(options?: RequestOptions): Promise<ScheduleResponse> {
    const payload = await this.#read('/api/schedule', isSchedule, options);
    if (isSchedule(payload)) return payload;
    throw new OpenFirenetError(
      'invalid_response',
      'Bridge returned an invalid schedule.',
    );
  }

  fetchVersion(options?: RequestOptions) {
    return this.#read('/api/version', isVersion, options);
  }

  async postControls(command: unknown, options?: RequestOptions) {
    const entries = commandEntries(command);
    return this.#read(
      '/api/controls',
      (result) => result.ok === true,
      options,
      entries,
    );
  }

  async postSchedule(command: unknown, options?: RequestOptions) {
    const entries = commandEntries(command, true);
    return this.#read(
      '/api/schedule',
      (result) => result.ok === true,
      options,
      entries,
    );
  }

  async #read(
    path: EndpointPath,
    validate: (payload: ResponseFields) => boolean,
    { signal: callerSignal }: RequestOptions = {},
    entries?: ReturnType<typeof commandEntries>,
  ) {
    const timeout = new globalThis.AbortController();
    const signal =
      callerSignal === undefined
        ? timeout.signal
        : globalThis.AbortSignal.any([callerSignal, timeout.signal]);
    const timer = timers.setTimeout(() => timeout.abort(), this.#timeoutMs);
    let response: Response | undefined;
    let payload: unknown;

    try {
      signal.throwIfAborted();
      const method = entries ? 'POST' : 'GET';
      const send = () => {
        const authorization =
          path === '/api/version'
            ? undefined
            : this.#digest?.authorization(method, path);
        return globalThis.fetch(`${this.#origin}${path}`, {
          method,
          headers: {
            ...(entries && { 'Content-Type': 'application/json' }),
            ...(authorization && { Authorization: authorization }),
          },
          ...(entries && { body: JSON.stringify(Object.fromEntries(entries)) }),
          redirect: 'manual',
          signal,
        });
      };
      const challenged = this.#digest?.challenged;
      response = await send();
      const challenge = response.headers.get('WWW-Authenticate');
      if (
        path !== '/api/version' &&
        response.status === 401 &&
        this.#digest?.accept(challenge) &&
        !entries &&
        (!challenged || challenge?.endsWith(', stale=true'))
      ) {
        payload = await readJson(response, path);
        if (isRecord(payload) && payload.error === 'password_required')
          response = await send();
      }
      if (
        response.status === 200 ||
        response.status === 401 ||
        response.status === 429 ||
        response.status === 403 ||
        response.status === 503 ||
        (entries && response.status === 422)
      ) {
        if (!response.bodyUsed) payload = await readJson(response, path);
      } else {
        await response.body?.cancel();
      }
      signal.throwIfAborted();
    } catch (error) {
      const status = response?.status;
      if (
        signal.aborted &&
        (error === signal.reason ||
          (error instanceof Error && error.name === 'AbortError') ||
          error instanceof TypeError)
      ) {
        if (timeout.signal.aborted && signal.reason === timeout.signal.reason) {
          throw new OpenFirenetError(
            'timeout',
            `Bridge request to ${path} timed out.`,
            { status },
          );
        }
        throw new OpenFirenetError(
          'cancelled',
          `Bridge request to ${path} was cancelled.`,
          { status },
        );
      }
      if (error instanceof TypeError && error.cause instanceof Error) {
        throw new OpenFirenetError(
          'network_failure',
          `Bridge communication failed for ${path}.`,
          { status },
        );
      }
      if (!response || !(error instanceof SyntaxError)) throw error;
      if (status === 200) {
        throw new OpenFirenetError(
          'invalid_json',
          `Bridge returned invalid JSON for ${path}.`,
          { status },
        );
      }
    } finally {
      timers.clearTimeout(timer);
    }

    if (!response)
      throw new Error('Bridge request finished without a response.');
    const { status } = response;
    if (status !== 200) throw httpError(response, payload);
    if (!isRecord(payload) || !validate(payload)) {
      throw new OpenFirenetError(
        'invalid_response',
        `Bridge returned an invalid response structure for ${path}.`,
        { status },
      );
    }

    const product =
      path === '/api/state' && isRecord(payload.device)
        ? payload.device.name
        : payload.app;
    if (
      (path === '/api/state' || path === '/api/version') &&
      (!isText(product) || !PRODUCT_NAME.test(product))
    ) {
      throw new OpenFirenetError(
        'incompatible_api',
        `The responder for ${path} does not identify as Open Firenet.`,
        { status },
      );
    }
    return payload;
  }
}
