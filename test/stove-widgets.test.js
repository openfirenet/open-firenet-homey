const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { dirname, join } = require('node:path');
const { test } = require('node:test');
const { Script } = require('node:vm');
const { normalizeState } = require('../lib/normalize-state');
const { readWidget, sendWidgetCommand } = require('../lib/stove-widgets');
const raw = require('./fixtures/state-5.4.0.json');

const mac = raw.device.mac.toLowerCase();

function setup(t) {
  const observation = {
    fresh: true,
    bridgeReachable: true,
    stoveConnected: true,
    state: normalizeState(raw),
  };
  const sendCommand = t.mock.fn(async () => ({ status: 'bridge_reported' }));
  const stove = {
    getName: () => 'Living room',
    getData: () => ({ id: mac }),
    bridgeSnapshot: () => observation,
    sendCommand,
  };
  const homey = {
    __: (key) => key,
    i18n: { getLanguage: () => 'en' },
    drivers: { getDriver: () => ({ getDevices: () => [stove] }) },
  };
  return { homey, observation, sendCommand };
}

test('widgets read cached observations and disable stale controls', (t) => {
  const { homey, observation } = setup(t);
  const view = readWidget(homey, mac, 'control');
  assert.equal(view.status, 'live');
  assert.equal(view.controls.target_temperature, 21);
  assert.equal(view.rows[0].display, '22.5 °C');
  assert.equal(readWidget(homey, '', 'status').status, 'choose_stove');
  assert.equal(readWidget(homey, 'wrong', 'diagnostics').status, 'unavailable');
  observation.fresh = false;
  const stale = readWidget(homey, mac, 'control');
  assert.equal(stale.status, 'stale');
  assert.equal(stale.controls.onoff, null);
  assert.equal(stale.rows[0].display, null);
});

test('widget commands select a paired stove and reject invalid or unrelated keys', async (t) => {
  const { homey, sendCommand } = setup(t);
  await assert.rejects(
    sendWidgetCommand(homey, { id: mac, control: 'heating_power', value: 37 }),
    /invalid_command/,
  );
  await assert.rejects(
    sendWidgetCommand(homey, { id: mac, control: 'constructor', value: true }),
    /invalid_command/,
  );
  await assert.rejects(
    sendWidgetCommand(homey, { id: 'invalid', control: 'onoff', value: true }),
    /connection/,
  );
  assert.equal(sendCommand.mock.callCount(), 0);
  await sendWidgetCommand(homey, { id: mac, control: 'onoff', value: false });
  assert.deepEqual(sendCommand.mock.calls[0].arguments[0], { on: false });
});

test('widget views contain valid browser script and both PNG previews', () => {
  for (const id of ['status', 'control', 'diagnostics']) {
    const directory = join(
      dirname(require.resolve('../app.json')),
      'widgets',
      `stove_${id}`,
    );
    const html = readFileSync(join(directory, 'public', 'index.html'), 'utf8');
    const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    assert.doesNotThrow(() => new Script(script));
    for (const theme of ['light', 'dark']) {
      const png = readFileSync(join(directory, `preview-${theme}.png`));
      assert.equal(png.subarray(1, 4).toString(), 'PNG');
    }
  }
});
