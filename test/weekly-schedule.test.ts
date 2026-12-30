import assert = require('node:assert/strict');
import { test, type TestContext } from 'node:test';
import { BridgeCommands } from '../lib/bridge-commands';
import { BridgeCoordinator } from '../lib/bridge-coordinator';
import state = require('./fixtures/state-5.4.0.json');
import fixture = require('./fixtures/schedule.json');
import { registerStoveFlows } from '../drivers/stove/flows';
import { OpenFirenetError } from '../lib/open-firenet-error';
import { commandEntries } from '../lib/command-values';

void test('packed slots preserve exact valid boundaries and reject malformed times', () => {
  for (const value of [0, 1, 2400, 23592400, 7590800, 102359]) {
    assert.deepEqual(commandEntries({ heatTimeMon1: value }, true), [
      ['heatTimeMon1', value],
    ]);
  }
  for (const value of [
    -1,
    '7000800',
    7000800.5,
    Number.MAX_SAFE_INTEGER + 1,
    24002401,
    7600800,
    7000860,
    7002401,
    7002500,
    7000700,
    8000700,
    24010000,
  ]) {
    assert.throws(() => commandEntries({ heatTimeMon1: value }, true), {
      code: 'invalid_command',
    });
  }
});

function setup(
  t: TestContext,
  numeric = false,
  bridgeVersion = state.device.version,
) {
  const raw: Omit<typeof state, 'numeric_link'> & { numeric_link?: boolean } =
    numeric
      ? {
          ...state,
          device: { ...state.device, version: bridgeVersion },
          stove: { ...state.stove, mainboard_version: '2.25' },
          version_frame: '?',
          schedule_slots_per_day: 1,
        }
      : state;
  if (numeric) {
    if (bridgeVersion === '5.4.0') raw.numeric_link = true;
    else delete raw.numeric_link;
  }
  const schedule = globalThis.structuredClone(fixture);
  if (numeric) schedule.slots_per_day = 1;
  const client = {
    fetchState: async () => raw,
    fetchSchedule: async () => globalThis.structuredClone(schedule),
    postSchedule: t.mock.fn(async (changes: Record<string, unknown>) => {
      return Object.assign(schedule.slots, changes);
    }),
    postControls: async () => assert.fail('Unexpected control command'),
  };
  const mac = state.device.mac.toLowerCase();
  const coordinator = new BridgeCoordinator(client, { expectedMac: mac });
  const commands = new BridgeCommands(client, coordinator, mac, {
    wait: async () => {},
  });
  t.after(() => {
    commands.dispose();
    coordinator.dispose();
  });
  type FlowHandler = (args: {
    device: object;
    day: string;
    slot: string;
    start?: string;
    end?: string;
  }) => Promise<boolean>;
  const listeners = new Map<string, FlowHandler>();
  const listener = (id: string) => {
    const run = listeners.get(id);
    assert.ok(run);
    return run;
  };
  const card = (id: string) => ({
    registerRunListener: (run: FlowHandler) => listeners.set(id, run),
    registerArgumentAutocompleteListener() {},
  });
  Reflect.apply(registerStoveFlows, undefined, [
    {
      __: (key: string) => key,
      flow: {
        getActionCard: card,
        getConditionCard: card,
        getDeviceTriggerCard: card,
      },
    },
  ]);
  const device = {
    sendCommand: (...args: Parameters<BridgeCommands['execute']>) =>
      commands.execute(...args),
  };
  const set = (day: string, slot: string, start: string, end: string) =>
    listener('stove_set_schedule_slot')({ device, day, slot, start, end });
  const clear = (day: string, slot: string) =>
    listener('stove_clear_schedule_slot')({ device, day, slot });
  return { commands, client, set, clear, schedule };
}

void test('preserves midnight and rejects overlapping edits before the entire transaction', async (t) => {
  const { commands, client } = setup(t);
  await assert.rejects(
    commands.execute({ heatTimeMon1: 7002400 }, { schedule: true }),
    { code: 'schedule_overlap' },
  );
  assert.equal(client.postSchedule.mock.callCount(), 0);
  assert.deepEqual(
    await commands.execute({ heatTimeMon2: 14302400 }, { schedule: true }),
    {
      status: 'bridge_reported',
      matches: ['heatTimeMon2'],
    },
  );
  assert.deepEqual(client.postSchedule.mock.calls[0]?.arguments[0], {
    heatTimeMon2: 14302400,
  });
});

void test('numeric schedules expose one slot per day and preserve midnight writes', async (t) => {
  const { commands, client, set } = setup(t, true);
  await assert.rejects(
    commands.execute({ heatTimeMon2: 0 }, { schedule: true }),
    { code: 'schedule_slot' },
  );
  assert.equal(client.postSchedule.mock.callCount(), 0);
  assert.equal(
    (await commands.execute({ heatTimeMon1: 0 }, { schedule: true })).status,
    'bridge_reported',
  );
  await set('Mon', '1', '23:59', '24:00');
  assert.deepEqual(client.postSchedule.mock.calls.at(-1)?.arguments[0], {
    heatTimeMon1: 23592400,
  });
});

void test('the earliest write-compatible bridge supports numeric schedule readback without a link flag', async (t) => {
  const { set, client, schedule } = setup(t, true, '5.0.0');
  const originalSlots = { ...schedule.slots };
  await assert.rejects(set('weekdays', '2', '06:30', '08:00'), {
    code: 'schedule_slot',
  });
  assert.equal(client.postSchedule.mock.callCount(), 0);
  assert.equal(await set('Mon', '1', '23:59', '24:00'), true);
  assert.equal(client.postSchedule.mock.callCount(), 1);
  assert.deepEqual(schedule.slots, {
    ...originalSlots,
    heatTimeMon1: 23592400,
  });
});

void test('Flow sets and clears one slot without touching activation or unrelated slots', async (t) => {
  const { set, clear, schedule, client } = setup(t);
  await set('Mon', '2', '22:00', '24:00');
  await clear('Mon', '2');
  assert.deepEqual(
    client.postSchedule.mock.calls.map(({ arguments: [patch] }) => patch),
    [{ heatTimeMon2: 22002400 }, { heatTimeMon2: 0 }],
  );
  assert.equal(schedule.active, true);
  assert.equal(schedule.slots.heatTimeMon1, fixture.slots.heatTimeMon1);
});

void test('Flow writes each selected group together and clears the selected group', async (t) => {
  const { set, clear, client } = setup(t);
  for (const [group, days] of [
    ['weekdays', ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']],
    ['weekend', ['Sat', 'Sun']],
    ['every_day', ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']],
  ] as const) {
    await set(group, '1', '00:00', '03:00');
    assert.deepEqual(
      client.postSchedule.mock.calls.at(-1)?.arguments[0],
      Object.fromEntries(days.map((day) => [`heatTime${day}1`, 300])),
    );
    await clear(group, '1');
    assert.deepEqual(
      client.postSchedule.mock.calls.at(-1)?.arguments[0],
      Object.fromEntries(days.map((day) => [`heatTime${day}1`, 0])),
    );
  }
  assert.equal(client.postSchedule.mock.callCount(), 6);
});

void test('Flow rejects invalid times and unsupported slots', async (t) => {
  const { set, clear, client } = setup(t, true);
  for (const [start, end] of [
    ['6:00', '09:00'],
    ['06:00\n', '09:00'],
    ['24:00', '24:00'],
    ['09:00', '06:00'],
    ['06:00', '06:00'],
    ['06:00', '24:01'],
  ] as const) {
    await assert.rejects(set('Mon', '1', start, end), /schedule_time/);
  }
  await assert.rejects(clear('weekend', '2'), { code: 'schedule_slot' });
  assert.equal(client.postSchedule.mock.callCount(), 0);
});

for (const [description, friday, code] of [
  ['contains a malformed packed time', 23002401, 'invalid_command'],
  ['overlaps the requested slot', 23002400, 'schedule_overlap'],
] as const) {
  void test(`a grouped Flow edit changes no slots when one day ${description}`, async (t) => {
    const { set, schedule, client } = setup(t);
    schedule.slots.heatTimeFri1 = friday;
    const before = globalThis.structuredClone(schedule);

    await assert.rejects(set('weekdays', '2', '23:30', '24:00'), { code });
    assert.equal(client.postSchedule.mock.callCount(), 0);
    assert.deepEqual(schedule, before);
  });
}

void test('concurrent Flow edits re-read the latest week and preserve external edits', async (t) => {
  const { set, clear, schedule, client } = setup(t);
  const clearFirst = clear('Mon', '1');
  schedule.slots.heatTimeSat2 = 18002000;
  await Promise.all([clearFirst, set('Mon', '2', '08:00', '10:00')]);
  assert.equal(schedule.slots.heatTimeMon1, 0);
  assert.equal(schedule.slots.heatTimeMon2, 8001000);
  assert.equal(schedule.slots.heatTimeSat2, 18002000);
  assert.equal(client.postSchedule.mock.callCount(), 2);
});

void test('schedule confirmation reports partial and unknown outcomes without replay', async (t) => {
  const { commands, schedule, client } = setup(t);
  const post = t.mock.method(
    client,
    'postSchedule',
    async (changes: Record<string, unknown>) => {
      if (typeof changes.heatTimeSat1 === 'number')
        schedule.slots.heatTimeSat1 = changes.heatTimeSat1;
      return {};
    },
  );
  assert.deepEqual(
    await commands.execute(
      { heatTimeSat1: 7000800, heatTimeSun1: 7000800 },
      { schedule: true },
    ),
    { status: 'partially_reported', matches: ['heatTimeSat1'] },
  );
  assert.deepEqual(
    await commands.execute({ heatTimeSun1: 7000800 }, { schedule: true }),
    { status: 'unconfirmed', matches: [] },
  );
  post.mock.mockImplementation(async () => {
    throw new OpenFirenetError('timeout', 'Timeout');
  });
  await assert.rejects(
    commands.execute({ heatTimeSun1: 7000800 }, { schedule: true }),
    { code: 'unconfirmed' },
  );
  assert.equal(post.mock.callCount(), 3);
});

void test('Flow sends no schedule write for a disconnected stove or unknown firmware', async (t) => {
  const { clear, client } = setup(t);
  const fetch = t.mock.method(client, 'fetchState', async () => ({
    ...state,
    device: { ...state.device, connected: false },
  }));
  await assert.rejects(clear('Mon', '1'), { code: 'stove_not_ready' });
  fetch.mock.mockImplementation(async () => ({
    ...state,
    device: { ...state.device, version: '5.5.0' },
  }));
  await assert.rejects(clear('Mon', '1'), { code: 'unsupported_command' });
  assert.equal(client.postSchedule.mock.callCount(), 0);
});
