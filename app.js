const Homey = require('homey');
const { BridgeRegistry } = require('./lib/bridge-registry');
const { registerStoveFlows } = require('./drivers/stove/flows');
const { registerStoveWidgets } = require('./lib/stove-widgets');

class OpenFirenetApp extends Homey.App {
  onInit() {
    registerStoveFlows(this.homey);
    registerStoveWidgets(this.homey);
    this.bridges = new BridgeRegistry({
      reportError: (error) => this.error(error),
    });
  }

  onUninit() {
    this.bridges?.dispose();
  }
}

module.exports = OpenFirenetApp;
