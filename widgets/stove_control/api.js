const { readWidget, sendWidgetCommand } = require('../../lib/stove-widgets');

module.exports = {
  async read({ homey, query }) {
    return readWidget(homey, query?.id, 'control');
  },
  async send({ homey, body }) {
    return sendWidgetCommand(homey, body);
  },
};
