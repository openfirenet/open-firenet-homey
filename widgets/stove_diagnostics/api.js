const { readWidget } = require('../../lib/stove-widgets');

module.exports = {
  async read({ homey, query }) {
    return readWidget(homey, query?.id, 'diagnostics');
  },
};
