const Homey = require('homey');
const { BridgeRegistry } = require('./lib/bridge-registry');
const { registerStoveFlows } = require('./drivers/stove/flows');
const { LATEST_REVIEWED_BRIDGE_VERSION } = require('./lib/stove-compatibility');

class OpenFirenetApp extends Homey.App {
  onInit() {
    registerStoveFlows(this.homey);
    this.bridges = new BridgeRegistry({
      reportError: (error) => this.error(error),
      reportUnverifiedFirmware: (version) =>
        this.log(
          this.homey.__('firmware.unverified', {
            version,
            profileVersion: LATEST_REVIEWED_BRIDGE_VERSION,
          }),
        ),
    });
  }

  onUninit() {
    this.bridges?.dispose();
  }
}

module.exports = OpenFirenetApp;
