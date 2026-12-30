import assert = require('node:assert/strict');
import { test, type TestContext } from 'node:test';
import { BridgeCommands } from '../lib/bridge-commands';
import { BridgeCoordinator } from '../lib/bridge-coordinator';
import { OpenFirenetError } from '../lib/open-firenet-error';
import fixture = require('./fixtures/state-5.4.0.json');

function setup(
  t: TestContext,
  postControls: (
    changes: Record<string, unknown>,
    controls: typeof fixture.controls,
    options: { signal: AbortSignal },
  ) => unknown,
  mac = '02:ab:00:00:00:21',
  wait: BridgeCommands['wait'] = async () => {},
) {
  const controls = { ...fixture.controls };
  const client = {
    fetchState: async () => ({ ...fixture, controls }),
    postControls: t.mock.fn(
      async (changes: unknown, options?: { signal?: AbortSignal }) => {
        assert.ok(
          changes && typeof changes === 'object' && !Array.isArray(changes),
        );
        assert.ok(options?.signal);
        const fields: Record<string, unknown> = Object.fromEntries(
          Object.entries(changes),
        );
        await postControls(fields, controls, { signal: options.signal });
        return { ok: true };
      },
    ),
    fetchSchedule: async (): Promise<never> => {
      throw new Error('Unexpected schedule request');
    },
    postSchedule: async (): Promise<never> => {
      throw new Error('Unexpected schedule write');
    },
  };
  const coordinator = new BridgeCoordinator(client, { expectedMac: mac });
  const commands = new BridgeCommands(client, coordinator, mac, {
    wait,
  });
  t.after(() => {
    commands.dispose();
    coordinator.dispose();
  });
  return { client, commands, coordinator };
}

void test('cancelling before dispatch leaves the bridge untouched', async (t) => {
  const { client, commands } = setup(t, () => {});
  const result = commands.execute({ mode: 'manual' });
  commands.dispose();
  await assert.rejects(result, { code: 'cancelled' });
  assert.equal(client.postControls.mock.callCount(), 0);
});

void test('cancelling a dispatched POST reports an unconfirmed write', async (t) => {
  const dispatched = Promise.withResolvers<void>();
  const { client, commands, coordinator } = setup(t, (_, __, { signal }) => {
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), {
        once: true,
      });
      dispatched.resolve();
    });
  });
  const result = commands.execute({ mode: 'manual' });
  await dispatched.promise;
  coordinator.stop();
  await assert.rejects(result, { code: 'unconfirmed' });
  assert.equal(client.postControls.mock.callCount(), 1);
});

void test('cancelling readback after acknowledgement reports an unconfirmed write', async (t) => {
  const confirming = Promise.withResolvers<void>();
  const { client, commands } = setup(
    t,
    () => {},
    undefined,
    (_, __, { signal }) => {
      return new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), {
          once: true,
        });
        confirming.resolve();
      });
    },
  );
  const result = commands.execute({ mode: 'manual' });
  await confirming.promise;
  commands.dispose();
  await assert.rejects(result, { code: 'unconfirmed' });
  assert.equal(client.postControls.mock.callCount(), 1);
});

void test('validates the entire command before dispatch and reads back settings in order', async (t) => {
  const { client, commands } = setup(t, (changes, controls) =>
    Object.assign(controls, changes),
  );
  await assert.rejects(
    commands.execute({ mode: 'manual', power_percent: 31 }),
    { code: 'invalid_command' },
  );
  assert.equal(client.postControls.mock.callCount(), 0);
  const results = await Promise.all([
    commands.execute({ mode: 'manual' }),
    commands.execute({ mode: 'auto' }),
  ]);
  assert.deepEqual(
    results.map(({ status }) => status),
    ['bridge_reported', 'bridge_reported'],
  );
  assert.deepEqual(
    client.postControls.mock.calls.map(({ arguments: [changes] }) => changes),
    [{ mode: 'manual' }, { mode: 'auto' }],
  );
});

void test('reports partial readback independently of the acknowledgement', async (t) => {
  const { commands } = setup(t, (changes, controls) => {
    assert.equal(typeof changes.mode, 'string');
    if (typeof changes.mode !== 'string') throw new Error('Missing mode');
    controls.mode = changes.mode;
  });
  assert.deepEqual(
    await commands.execute({ mode: 'manual', power_percent: 55 }),
    {
      status: 'partially_reported',
      matches: ['mode'],
    },
  );
});

void test('never replays an ambiguous write', async (t) => {
  const { commands, client } = setup(t, () => {
    throw new OpenFirenetError('timeout', 'Timeout');
  });
  await assert.rejects(commands.execute({ mode: 'auto' }), (error) => {
    assert.ok(error instanceof OpenFirenetError);
    assert.ok(error.cause instanceof OpenFirenetError);
    assert.equal(error.code, 'unconfirmed');
    assert.equal(error.cause.code, 'timeout');
    return true;
  });
  assert.equal(client.postControls.mock.callCount(), 1);
});

void test('rejects a different bridge before dispatch', async (t) => {
  const { commands, client } = setup(t, () => {}, '02:ab:00:00:00:99');
  await assert.rejects(commands.execute({ mode: 'auto' }), {
    code: 'identity_mismatch',
  });
  assert.equal(client.postControls.mock.callCount(), 0);
});
