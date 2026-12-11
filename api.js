const { commandEntries } = require('./lib/command-values');
const { OpenFirenetError } = require('./lib/open-firenet-error');

function pairedStove(homey, id) {
  const stove =
    typeof id === 'string' &&
    homey.drivers
      .getDriver('stove')
      .getDevices()
      .find((device) => device.getData().id === id);
  if (!stove)
    throw new OpenFirenetError('connection', 'Choose a paired stove.');
  return stove;
}

async function scheduleRequest(homey, id, run) {
  try {
    const stove = pairedStove(homey, id);
    const bridge = homey.app.bridges.get(stove.getData().id);
    if (!bridge)
      throw new OpenFirenetError('connection', 'The stove is unavailable.');
    return await run(bridge.commands);
  } catch (error) {
    if (!(error instanceof OpenFirenetError)) homey.app.error(error);
    const keys = [
      'invalid_command',
      'unsupported_command',
      'stove_not_ready',
      'not_accepted',
      'busy',
      'schedule_changed',
    ];
    throw new Error(
      homey.__(
        `errors.${keys.includes(error.code) ? error.code : 'connection'}`,
      ),
      { cause: error },
    );
  }
}

module.exports = {
  async listStoves({ homey }) {
    return homey.drivers
      .getDriver('stove')
      .getDevices()
      .map((device) => ({
        id: device.getData().id,
        name: device.getName(),
      }));
  },

  async getSchedule({ homey, params }) {
    return scheduleRequest(homey, params.id, (commands) =>
      commands.readSchedule(),
    );
  },

  async applySchedule({ homey, params, body }) {
    return scheduleRequest(homey, params.id, (commands) => {
      const expected = Object.fromEntries(commandEntries(body?.expected, true));
      return commands.execute(body?.slots, { schedule: true, expected });
    });
  },

  async setScheduleActive({ homey, params, body }) {
    return scheduleRequest(homey, params.id, (commands) =>
      commands.execute({ heating_times_active: body?.active }),
    );
  },
};
