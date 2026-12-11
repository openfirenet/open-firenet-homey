const Homey = require('homey');
const { BridgeRegistry } = require('./lib/bridge-registry');

class OpenFirenetApp extends Homey.App {
  onInit() {
    this.bridges = new BridgeRegistry({
      reportError: (error) => this.error(error),
    });
  }

  onUninit() {
    this.bridges?.dispose();
  }
}

module.exports = OpenFirenetApp;
