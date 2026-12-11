const assert = require('node:assert/strict');
const { test } = require('node:test');
const { BridgeCommands } = require('../lib/bridge-commands');
const { BridgeCoordinator } = require('../lib/bridge-coordinator');
const { OpenFirenetError } = require('../lib/open-firenet-error');
const fixture = require('./fixtures/state-5.4.0.json');

function setup(t, postControls, mac = '02:ab:00:00:00:21') {
  const controls = { ...fixture.controls };
  const client = {
    fetchState: async () => ({ ...fixture, controls }),
    postControls: t.mock.fn((changes) => postControls(changes, controls)),
  };
  const coordinator = new BridgeCoordinator(client, { expectedMac: mac });
  const commands = new BridgeCommands(client, coordinator, mac, {
    wait: async () => {},
  });
  t.after(() => {
    commands.dispose();
    coordinator.dispose();
  });
  return { client, commands };
}

test('validates the entire command before dispatch and reads back settings in order', async (t) => {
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

test('reports partial readback independently of the acknowledgement', async (t) => {
  const { commands } = setup(t, (changes, controls) => {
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

test('never replays an ambiguous write', async (t) => {
  const { commands, client } = setup(t, () => {
    throw new OpenFirenetError('timeout', 'Timeout');
  });
  await assert.rejects(commands.execute({ mode: 'auto' }), (error) => {
    assert.equal(error.code, 'unconfirmed');
    assert.equal(error.cause.code, 'timeout');
    return true;
  });
  assert.equal(client.postControls.mock.callCount(), 1);
});

test('rejects a different bridge before dispatch', async (t) => {
  const { commands, client } = setup(t, () => {}, '02:ab:00:00:00:99');
  await assert.rejects(commands.execute({ mode: 'auto' }), {
    code: 'identity_mismatch',
  });
  assert.equal(client.postControls.mock.callCount(), 0);
});
