import assert = require('node:assert/strict');
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { normalizeState } from '../lib/normalize-state';
import {
  OpenFirenetClient,
  OpenFirenetError,
} from '../lib/open-firenet-client';
import state = require('./fixtures/state-5.4.0.json');
import legacyState = require('./fixtures/state-legacy.json');
import controls = require('./fixtures/controls.json');
import schedule = require('./fixtures/schedule.json');

const ENDPOINT = 'bridge.example';
const RESPONSE_LIMIT_BYTES = 32 * 1024;
const VERSION = {
  app: 'Open Firenet',
  version: '5.4.0',
  build_date: 'Dec 10 2026',
  build_time: '10:30:00',
  target: 'ESP32-S3',
};

for (const [method, path, payload] of [
  ['fetchState', '/api/state', state],
  ['fetchControls', '/api/controls', controls],
  ['fetchSchedule', '/api/schedule', schedule],
  ['fetchVersion', '/api/version', VERSION],
] as const) {
  void test(`${method} reads the verified path and returns its wire payload`, async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async () =>
      globalThis.Response.json(payload),
    );

    assert.deepEqual(await new OpenFirenetClient(ENDPOINT)[method](), payload);
    assert.equal(fetch.mock.callCount(), 1);
    const call = fetch.mock.calls[0];
    assert.ok(call);
    const [url, options] = call.arguments;
    assert.ok(options);
    assert.equal(url, `http://${ENDPOINT}${path}`);
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'manual');
  });
}

void test('posts only validated control or schedule JSON and surfaces explicit refusal', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    globalThis.Response.json({ error: 'not_accepted' }, { status: 422 }),
  );
  const client = new OpenFirenetClient(ENDPOINT);
  await assert.rejects(client.postControls({ mode: 'auto', arbitrary: true }), {
    code: 'invalid_command',
  });
  await assert.rejects(client.postSchedule({ heatTimeMon1: 24002300 }), {
    code: 'invalid_command',
  });
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(client.postControls({ mode: 'auto' }), {
    code: 'not_accepted',
  });
  await assert.rejects(client.postSchedule({ heatTimeMon1: 7002400 }), {
    code: 'not_accepted',
  });
  assert.deepEqual(
    fetch.mock.calls.map(({ arguments: [url, options] }) => {
      assert.ok(options && typeof options.body === 'string');
      return [url, options.method, JSON.parse(options.body)];
    }),
    [
      [`http://${ENDPOINT}/api/controls`, 'POST', { mode: 'auto' }],
      [`http://${ENDPOINT}/api/schedule`, 'POST', { heatTimeMon1: 7002400 }],
    ],
  );
});

void test('uses only the configured HTTP authority for hostnames, IPv4 and IPv6', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    globalThis.Response.json(VERSION),
  );
  const endpoints = [
    ['open-firenet', 'http://open-firenet'],
    ['http://OPEN-FIRENET.local/', 'http://open-firenet.local'],
    ['http://192.0.2.21:8080', 'http://192.0.2.21:8080'],
    ['[2001:db8::1]:8080', 'http://[2001:db8::1]:8080'],
    ['2001:db8::1', 'http://[2001:db8::1]'],
  ];

  for (const [endpoint] of endpoints)
    await new OpenFirenetClient(endpoint).fetchVersion();
  assert.deepEqual(
    fetch.mock.calls.map(({ arguments: [url] }) => url),
    endpoints.map(([, origin]) => `${origin}/api/version`),
  );
});

void test('rejects malformed, ambiguous or decorated addresses before calling fetch', (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () =>
    assert.fail('Invalid endpoint made a request.'),
  );
  for (const endpoint of [
    null,
    '',
    ' bridge.example',
    'bridge.example\n',
    'https://bridge.example',
    'http:/bridge.example',
    'http://user:password@bridge.example',
    'http://@bridge.example',
    'bridge.example/api/state',
    'bridge.example?query',
    'bridge.example?',
    'bridge.example#fragment',
    'bridge.example#',
    'bridge.example\\other',
    'bridge..example',
    '-bridge.example',
    'bridge-.example',
    'bridge.example.',
    '288.0.0.1',
    '127.1',
    '0x7f000001',
    '192.000.2.21',
    'bridge.example:0',
    'bridge.example:65536',
    '[fe80::1%25eth0]',
    '[broken]',
    '[192.0.2.21]',
  ]) {
    assert.throws(() => new OpenFirenetClient(endpoint), {
      name: 'OpenFirenetError',
      code: 'invalid_endpoint',
    });
  }
  assert.equal(fetch.mock.callCount(), 0);
});

void test('rejects invalid timeout configuration', () => {
  for (const timeoutMs of [
    0,
    -1,
    0.5,
    '5000',
    Number.NaN,
    Number.POSITIVE_INFINITY,
    2_147_483_648,
  ]) {
    assert.throws(
      () => new OpenFirenetClient(ENDPOINT, { timeoutMs }),
      RangeError,
    );
  }
});

void test('classifies transport failure without exposing the address or retrying', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('fetch failed', {
      cause: new Error(`Connection refused by ${ENDPOINT}`),
    });
  });

  await assert.rejects(
    new OpenFirenetClient(ENDPOINT).fetchState(),
    (error) => {
      assert.ok(error instanceof OpenFirenetError);
      assert.equal(error.code, 'network_failure');
      assert.equal(error.status, null);
      assert.ok(!error.message.includes(ENDPOINT));
      assert.equal(error.cause, undefined);
      return true;
    },
  );
  assert.equal(fetch.mock.callCount(), 1);
});

void test('propagates unexpected programming errors', async (t) => {
  const unexpected = new TypeError('Invalid test wiring');
  t.mock.method(globalThis, 'fetch', async () => {
    throw unexpected;
  });

  await assert.rejects(
    new OpenFirenetClient(ENDPOINT).fetchState(),
    (error) => error === unexpected,
  );
});

function waitForAbort(signal: AbortSignal) {
  return new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), {
      once: true,
    });
  });
}

void test('enforces the default 5000 ms deadline without retrying', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fetch = t.mock.method(
    globalThis,
    'fetch',
    (_input: Parameters<typeof globalThis.fetch>[0], init?: RequestInit) => {
      assert.ok(init?.signal);
      return waitForAbort(init.signal);
    },
  );

  const request = new OpenFirenetClient(ENDPOINT).fetchState();
  const rejected = assert.rejects(request, { code: 'timeout', status: null });
  const signal = fetch.mock.calls[0]?.arguments[1]?.signal;
  assert.ok(signal);
  t.mock.timers.tick(4999);
  assert.equal(signal.aborted, false);
  t.mock.timers.tick(1);
  await rejected;
  assert.equal(fetch.mock.callCount(), 1);
});

void test('applies the configured timeout through JSON body reading', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const bodyReading = Promise.withResolvers<void>();
  t.mock.method(
    globalThis,
    'fetch',
    async (
      _input: Parameters<typeof globalThis.fetch>[0],
      init?: RequestInit,
    ) => {
      const signal = init?.signal;
      assert.ok(signal);
      return new globalThis.Response(
        new ReadableStream(
          {
            pull() {
              bodyReading.resolve();
              return waitForAbort(signal);
            },
          },
          { highWaterMark: 0 },
        ),
      );
    },
  );

  const request = new OpenFirenetClient(ENDPOINT, {
    timeoutMs: 35,
  }).fetchState();
  const rejected = assert.rejects(request, { code: 'timeout', status: 200 });
  await Promise.race([bodyReading.promise, rejected]);
  t.mock.timers.tick(35);
  await rejected;
});

void test('caller cancellation wins over a later timeout', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const caller = new globalThis.AbortController();
  const fetch = t.mock.method(
    globalThis,
    'fetch',
    (_input: Parameters<typeof globalThis.fetch>[0], init?: RequestInit) => {
      assert.ok(init?.signal);
      return waitForAbort(init.signal);
    },
  );

  const request = new OpenFirenetClient(ENDPOINT, { timeoutMs: 20 }).fetchState(
    { signal: caller.signal },
  );
  const rejected = assert.rejects(request, { code: 'cancelled' });
  caller.abort(new Error('Caller cancelled the request'));
  t.mock.timers.tick(20);
  await rejected;
  assert.equal(fetch.mock.callCount(), 1);
});

void test('a pre-aborted caller does not make a request', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () =>
    assert.fail('Cancelled request reached fetch.'),
  );
  const signal = globalThis.AbortSignal.abort('Stopped');

  await assert.rejects(
    new OpenFirenetClient(ENDPOINT).fetchVersion({ signal }),
    { code: 'cancelled' },
  );
  assert.equal(fetch.mock.callCount(), 0);
});

for (const [refused, code] of [
  ['host', 'hostname_refused'],
  ['origin', 'origin_refused'],
]) {
  void test(`preserves the verified ${refused} refusal without trusting response addresses`, async (t) => {
    const body = {
      ok: false,
      refused,
      host: 'untrusted.example',
      ip: '192.0.2.222',
    };
    const fetch = t.mock.method(globalThis, 'fetch', async () =>
      globalThis.Response.json(body, { status: 403 }),
    );

    await assert.rejects(
      new OpenFirenetClient(ENDPOINT).fetchState(),
      (error) => {
        assert.ok(error instanceof OpenFirenetError);
        assert.equal(error.code, code);
        assert.equal(error.status, 403);
        assert.equal(error.protocolError, refused);
        assert.doesNotMatch(error.message, /untrusted\.example|192\.0\.2\.222/);
        return true;
      },
    );
    assert.equal(fetch.mock.callCount(), 1);
  });
}

void test('preserves stove_not_ready and parses Retry-After without retrying', async (t) => {
  t.mock.timers.enable({
    apis: ['Date'],
    now: new Date('2026-12-10T10:00:00Z'),
  });
  const cases = [
    ['5', 5000],
    ['0', 0],
    ['Thu, 10 Dec 2026 10:00:07 GMT', 7000],
    ['Thu, 10 Dec 2026 09:59:59 GMT', 0],
    [null, null],
    ['-4', null],
    ['0.5', null],
    ['later', null],
  ] as const;
  const fetch = t.mock.method(globalThis, 'fetch', () =>
    assert.fail('Unexpected extra fetch call.'),
  );
  for (const [retryAfter, expected] of cases) {
    const headers = new Headers();
    if (retryAfter !== null) headers.set('Retry-After', retryAfter);
    fetch.mock.mockImplementationOnce(async () =>
      globalThis.Response.json(
        { ok: false, error: 'stove_not_ready' },
        { status: 503, headers },
      ),
    );
    await assert.rejects(new OpenFirenetClient(ENDPOINT).fetchControls(), {
      code: 'stove_not_ready',
      status: 503,
      protocolError: 'stove_not_ready',
      retryAfterMs: expected,
    });
  }
  assert.equal(fetch.mock.callCount(), cases.length);
});

void test('rejects redirects and does not call the Location URL', async (t) => {
  const fetch = t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new globalThis.Response(null, {
        status: 302,
        headers: { Location: 'http://untrusted.example/api/state' },
      }),
  );

  await assert.rejects(new OpenFirenetClient(ENDPOINT).fetchState(), {
    code: 'unexpected_http_status',
    status: 302,
  });
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(fetch.mock.calls[0]?.arguments[1]?.redirect, 'manual');
});

void test('unexpected statuses retain their status even when the error body is not JSON', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () =>
    assert.fail('Unexpected extra fetch call.'),
  );
  for (const status of [403, 404, 500, 503]) {
    fetch.mock.mockImplementationOnce(
      async () =>
        new globalThis.Response('<html>Server error</html>', { status }),
    );
    await assert.rejects(new OpenFirenetClient(ENDPOINT).fetchState(), {
      code: 'unexpected_http_status',
      status,
      protocolError: null,
    });
  }
  assert.equal(fetch.mock.callCount(), 4);
});

void test('distinguishes malformed JSON from a structurally invalid JSON response', async (t) => {
  const fetch = t.mock.method(
    globalThis,
    'fetch',
    async () => new globalThis.Response('{ broken'),
  );
  const client = new OpenFirenetClient(ENDPOINT);
  await assert.rejects(client.fetchState(), {
    code: 'invalid_json',
    status: 200,
  });

  for (const [method, payload] of [
    ['fetchState', []],
    ['fetchState', { device: {}, stove: [], sensors: {}, controls: {} }],
    [
      'fetchControls',
      { on: false, power_percent: '70', mode: 'auto', target_temperature: 20 },
    ],
    ['fetchSchedule', { ok: true, slots: {} }],
    ['fetchVersion', { app: 'Open Firenet', version: '' }],
  ] as const) {
    fetch.mock.mockImplementationOnce(async () =>
      globalThis.Response.json(payload),
    );
    await assert.rejects(client[method](), {
      code: 'invalid_response',
      status: 200,
    });
  }
});

void test('rejects an explicitly unrelated responder without enforcing a minimum firmware version', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () =>
    assert.fail('Unexpected extra fetch call.'),
  );
  const client = new OpenFirenetClient(ENDPOINT);
  fetch.mock.mockImplementationOnce(async () =>
    globalThis.Response.json({ ...VERSION, app: 'Another device' }),
  );
  await assert.rejects(client.fetchVersion(), {
    code: 'incompatible_api',
    status: 200,
  });

  const olderVersion = { ...VERSION, app: 'Open-Firenet', version: '3.2.0' };
  fetch.mock.mockImplementationOnce(async () =>
    globalThis.Response.json(olderVersion),
  );
  assert.deepEqual(await client.fetchVersion(), olderVersion);
});

void test('requires a recognized product label even when the state structure or MAC looks valid', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () =>
    assert.fail('Unexpected extra fetch call.'),
  );
  const client = new OpenFirenetClient(ENDPOINT);
  for (const payload of [
    { device: {}, stove: {}, sensors: {}, controls: {} },
    {
      ...state,
      device: { mac: state.device.mac, version: state.device.version },
    },
    { ...state, device: { ...state.device, name: 'Another bridge' } },
  ]) {
    fetch.mock.mockImplementationOnce(async () =>
      globalThis.Response.json(payload),
    );
    await assert.rejects(client.fetchState(), {
      code: 'incompatible_api',
      status: 200,
    });
  }
  assert.equal(fetch.mock.callCount(), 3);
});

void test('recognizes the bridge separately from its persistent MAC and stove link', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () =>
    assert.fail('Unexpected extra fetch call.'),
  );
  const client = new OpenFirenetClient(ENDPOINT);
  const disconnected = {
    ...state,
    device: { ...state.device, connected: false },
    version_ack: false,
    stove: { model: null, mainboard_version: null },
  };

  for (const [payload, mac, connected] of [
    [disconnected, '02:ab:00:00:00:21', false],
    [
      { ...disconnected, device: { name: 'Open Firenet', connected: false } },
      null,
      false,
    ],
    [
      {
        ...disconnected,
        device: { ...disconnected.device, mac: '00:00:00:00:00:00' },
      },
      null,
      false,
    ],
    [legacyState, '02:ab:00:00:00:22', true],
  ]) {
    fetch.mock.mockImplementationOnce(async () =>
      globalThis.Response.json(payload),
    );
    const raw = await client.fetchState();
    assert.deepEqual(raw, payload);
    const normalized = normalizeState(raw);
    assert.equal(normalized.bridge.mac, mac);
    assert.equal(normalized.stove.connected, connected);
  }
  assert.equal(fetch.mock.callCount(), 4);
});

void test('accepts a response at the byte limit with no Content-Length and split UTF-8', async (t) => {
  const payload = { ...state, status: { ssid: 'Exemple-é' } };
  const json = Buffer.from(JSON.stringify(payload));
  const split = json.indexOf(Buffer.from('é')) + 1;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(json.subarray(0, split));
      controller.enqueue(json.subarray(split));
      controller.enqueue(
        Buffer.alloc(RESPONSE_LIMIT_BYTES - json.length, 0x20),
      );
      controller.close();
    },
  });
  const response = new globalThis.Response(body);
  assert.equal(response.headers.get('Content-Length'), null);
  t.mock.method(globalThis, 'fetch', async () => response);

  assert.deepEqual(await new OpenFirenetClient(ENDPOINT).fetchState(), payload);
});

void test('rejects and cancels oversized bodies independently of Content-Length', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () =>
    assert.fail('Unexpected extra fetch call.'),
  );
  const client = new OpenFirenetClient(ENDPOINT);

  for (const [status, headers] of [
    [200, {}],
    [200, { 'Content-Length': '10' }],
    [503, {}],
  ] as const) {
    const cancel = t.mock.fn();
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(Buffer.alloc(RESPONSE_LIMIT_BYTES, 0x20));
        controller.enqueue(Buffer.from(' '));
      },
      cancel,
    });
    fetch.mock.mockImplementationOnce(
      async () => new globalThis.Response(body, { status, headers }),
    );
    await assert.rejects(client.fetchState(), {
      code: 'response_too_large',
      status,
    });
    assert.equal(cancel.mock.callCount(), 1);
  }
  assert.equal(fetch.mock.callCount(), 3);
});

void test('decodes a legacy invalid UTF-8 byte inside an otherwise valid state response', async (t) => {
  const payload = { ...state, status: { ssid: 'placeholder' } };
  const [before, after] = JSON.stringify(payload).split('placeholder');
  assert.ok(before !== undefined && after !== undefined);
  const body = Buffer.concat([
    Buffer.from(before),
    Buffer.from([0xff]),
    Buffer.from(after),
  ]);
  t.mock.method(globalThis, 'fetch', async () => new globalThis.Response(body));

  const raw = await new OpenFirenetClient(ENDPOINT).fetchState();
  assert.ok(
    raw.device && typeof raw.device === 'object' && 'version' in raw.device,
  );
  assert.ok(
    raw.status && typeof raw.status === 'object' && 'ssid' in raw.status,
  );
  assert.equal(raw.device.version, '5.4.0');
  assert.equal(raw.status.ssid, '\uFFFD');
});

void test('accepts the verified legacy controls keys and numeric-link schedule metadata', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () =>
    assert.fail('Unexpected extra fetch call.'),
  );
  const client = new OpenFirenetClient(ENDPOINT);
  const legacyControls = {
    onOff: 0,
    operatingMode: 1,
    tempRoomTarget: 210,
    heatingPower: 65,
  };
  fetch.mock.mockImplementationOnce(async () =>
    globalThis.Response.json(legacyControls),
  );
  assert.deepEqual(await client.fetchControls(), legacyControls);

  const numericSchedule = {
    ...schedule,
    slots_per_day: 1,
    slots: { heatTimeMon1: 7000900, heatTimeMon2: 0 },
    day_ranges: { Mon: { start: 420, end: 540 } },
  };
  fetch.mock.mockImplementationOnce(async () =>
    globalThis.Response.json(numericSchedule),
  );
  assert.deepEqual(await client.fetchSchedule(), numericSchedule);
});
