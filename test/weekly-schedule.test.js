const assert = require('node:assert/strict');
const { test } = require('node:test');
const { BridgeCommands } = require('../lib/bridge-commands');
const { BridgeCoordinator } = require('../lib/bridge-coordinator');
const state = require('./fixtures/state-5.4.0.json');
const fixture = require('./fixtures/schedule.json');

function setup(t, numeric = false) {
  const raw = numeric
    ? {
        ...state,
        stove: { ...state.stove, mainboard_version: '2.25' },
        numeric_link: true,
        schedule_slots_per_day: 1,
      }
    : state;
  const schedule = globalThis.structuredClone(fixture);
  if (numeric) schedule.slots_per_day = 1;
  const client = {
    fetchState: async () => raw,
    fetchSchedule: async () => globalThis.structuredClone(schedule),
    postSchedule: t.mock.fn(async (changes) =>
      Object.assign(schedule.slots, changes),
    ),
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
  return { commands, client };
}

test('preserves midnight and rejects overlapping edits before the entire transaction', async (t) => {
  const { commands, client } = setup(t);
  const { slots, slotsPerDay } = await commands.readSchedule();
  assert.equal(slotsPerDay, 2);
  assert.equal(Object.keys(slots).length, 14);
  await assert.rejects(
    commands.execute(
      { heatTimeMon1: 7002400 },
      { schedule: true, expected: slots },
    ),
    { code: 'invalid_command' },
  );
  assert.equal(client.postSchedule.mock.callCount(), 0);
  assert.deepEqual(
    await commands.execute(
      { ...slots, heatTimeMon2: 14302400 },
      { schedule: true, expected: slots },
    ),
    {
      status: 'bridge_reported',
      matches: ['heatTimeMon2'],
    },
  );
  assert.deepEqual(client.postSchedule.mock.calls[0].arguments[0], {
    heatTimeMon2: 14302400,
  });
  await assert.rejects(
    commands.execute({ heatTimeMon1: 0 }, { schedule: true, expected: slots }),
    { code: 'schedule_changed' },
  );
});

test('numeric schedules expose and write a single range per day', async (t) => {
  const { commands, client } = setup(t, true);
  const { slots, slotsPerDay } = await commands.readSchedule();
  assert.equal(slotsPerDay, 1);
  assert.equal(Object.keys(slots).length, 7);
  await assert.rejects(
    commands.execute({ heatTimeMon2: 0 }, { schedule: true, expected: slots }),
    { code: 'invalid_command' },
  );
  assert.equal(client.postSchedule.mock.callCount(), 0);
  assert.equal(
    (
      await commands.execute(
        { heatTimeMon1: 0 },
        { schedule: true, expected: slots },
      )
    ).status,
    'bridge_reported',
  );
});
