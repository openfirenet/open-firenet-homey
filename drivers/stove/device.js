const Homey = require('homey');
const {
  DEFAULT_POLL_INTERVAL_MS,
  validatePollInterval,
} = require('../../lib/bridge-coordinator');

class StoveDevice extends Homey.Device {
  async onInit() {
    const interval =
      this.getSetting('poll_interval') ?? DEFAULT_POLL_INTERVAL_MS;
    await this.setUnavailable(this.homey.__('errors.connection'));
    this.detach = this.homey.app.bridges.attach(
      this.getData().id,
      {
        address: this.getStoreValue('address'),
        interval,
      },
      (snapshot) => this.onObservation(snapshot),
    );
  }

  onUninit() {
    this.detach?.();
  }

  onDeleted() {
    this.detach?.();
  }

  onSettings({ newSettings, changedKeys }) {
    if (!changedKeys.includes('poll_interval')) return;
    try {
      validatePollInterval(newSettings.poll_interval);
    } catch {
      throw new Error(this.homey.__('errors.poll_interval'));
    }
    this.homey.app.bridges.setInterval(
      this.getData().id,
      newSettings.poll_interval,
    );
  }

  async onObservation(snapshot) {
    const available = snapshot.fresh && snapshot.stoveConnected === true;
    if (available === this.getAvailable()) return;
    if (available) await this.setAvailable();
    else await this.setUnavailable(this.homey.__('errors.connection'));
  }
}

module.exports = StoveDevice;
