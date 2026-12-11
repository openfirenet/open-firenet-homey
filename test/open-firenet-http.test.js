const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { test } = require('node:test');
const { setImmediate } = require('node:timers/promises');
const { OpenFirenetClient } = require('../lib/open-firenet-client');
const state = require('./fixtures/state-5.4.0.json');

const LOOPBACK = '127.0.0.1';

async function startServer(t, handleRequest) {
  const server = createServer(handleRequest);
  t.after(async () => {
    if (!server.listening) return;
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  });

  const listening = once(server, 'listening');
  server.listen(0, LOOPBACK);
  await listening;
  return new OpenFirenetClient(`${LOOPBACK}:${server.address().port}`);
}

function observeNativeHeaders(t) {
  const nativeFetch = globalThis.fetch;
  const headers = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', async (...args) => {
    const response = await nativeFetch(...args);
    headers.resolve();
    return response;
  });
  return headers.promise;
}

test(
  'native fetch reads JSON served in chunks with no Content-Length',
  { timeout: 6000 },
  async (t) => {
    const requests = [];
    const client = await startServer(t, (request, response) => {
      requests.push({ method: request.method, path: request.url });
      const json = JSON.stringify(state);
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.write(json.slice(0, 20));
      response.end(json.slice(20));
    });

    assert.deepEqual(await client.fetchState(), state);
    assert.deepEqual(requests, [{ method: 'GET', path: '/api/state' }]);
  },
);

test(
  'native fetch returns the redirect response without requesting its Location',
  { timeout: 6000 },
  async (t) => {
    const paths = [];
    const client = await startServer(t, (request, response) => {
      paths.push(request.url);
      if (request.url === '/api/state') {
        response.writeHead(302, { Location: '/redirect-target' });
        response.end('Moved');
      } else {
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify(state));
      }
    });

    await assert.rejects(client.fetchState(), {
      code: 'unexpected_http_status',
      status: 302,
    });
    assert.deepEqual(paths, ['/api/state']);
  },
);

test(
  'caller cancellation stops a stalled native response body',
  { timeout: 6000 },
  async (t) => {
    const client = await startServer(t, (_, response) => {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.write('{"device":');
    });
    const headers = observeNativeHeaders(t);
    const caller = new globalThis.AbortController();
    const rejected = assert.rejects(
      client.fetchState({ signal: caller.signal }),
      {
        code: 'cancelled',
        status: 200,
      },
    );

    await Promise.race([headers, rejected]);
    // Let the client consume the headers and start reading the unfinished body.
    await setImmediate();
    caller.abort();
    await rejected;
  },
);

test(
  'an interrupted native response body is classified as a network failure',
  { timeout: 6000 },
  async (t) => {
    let socket;
    const client = await startServer(t, (request, response) => {
      socket = request.socket;
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.write('{"device":');
    });
    const headers = observeNativeHeaders(t);
    const rejected = assert.rejects(client.fetchState(), {
      code: 'network_failure',
      status: 200,
    });

    await Promise.race([headers, rejected]);
    await setImmediate();
    socket.destroy();
    await rejected;
  },
);
