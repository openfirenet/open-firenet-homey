import Homey = require('homey');
import { BridgeRegistry } from './lib/bridge-registry';
import { registerStoveFlows } from './drivers/stove/flows';
import { LATEST_REVIEWED_BRIDGE_VERSION } from './lib/stove-compatibility';

class OpenFirenetApp extends Homey.App {
  declare bridges: BridgeRegistry;

  onInit() {
    registerStoveFlows(this.homey);
    this.bridges = new BridgeRegistry({
      reportError: (error: unknown) => this.error(error),
      reportUnverifiedFirmware: (version: string) =>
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

export = OpenFirenetApp;
