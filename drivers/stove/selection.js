const { OpenFirenetError } = require('../../lib/open-firenet-error');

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

function listStoves(homey) {
  return homey.drivers
    .getDriver('stove')
    .getDevices()
    .map((device) => ({ id: device.getData().id, name: device.getName() }));
}

module.exports = { pairedStove, listStoves };
