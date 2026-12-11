const Homey = require('homey');
const { supportsMultiAir } = require('../../lib/multiair');

class MultiAirDriver extends Homey.Driver {
  onInit() {
    const flow = this.homey.flow;
    flow
      .getDeviceTriggerCard('multiair_changed')
      .registerRunListener(({ field }, state) => state.fields.includes(field));
    flow
      .getConditionCard('multiair_is')
      .registerRunListener(({ device, selection }) => {
        const fan = device.currentFan();
        if (!fan) return false;
        if (selection === 'on') return fan.active === true;
        if (selection === 'auto') return fan.level === 0;
        return selection === 'manual' && fan.level > 0;
      });
    for (const id of ['multiair_speed', 'multiair_auto', 'multiair_trim']) {
      flow
        .getActionCard(`set_${id}`)
        .registerRunListener(async ({ device, value }) => {
          if (id === 'multiair_auto' && !['auto', 'manual'].includes(value))
            throw new Error(this.homey.__('errors.invalid_command'));
          await device.triggerCapabilityListener(
            id,
            id === 'multiair_auto' ? value === 'auto' : value,
          );
          return true;
        });
    }
  }

  async onPairListDevices() {
    const stoves = this.homey.drivers.getDriver('stove').getDevices();
    const paired = new Set(
      this.getDevices().map((device) => device.getData().id),
    );
    return stoves.flatMap((stove) => {
      const snapshot = stove.bridgeSnapshot();
      if (
        !snapshot?.fresh ||
        !supportsMultiAir(snapshot.state, stove.getSetting('multiair_override'))
      )
        return [];
      const mac = stove.getData().id;
      return [1, 2].flatMap((index) => {
        const id = `${mac}/fan/${index}`;
        if (paired.has(id)) return [];
        return [
          {
            name: `${stove.getName()} · ${this.homey.__('fan.name')} ${index}`,
            data: { id, mac, index },
          },
        ];
      });
    });
  }
}

module.exports = MultiAirDriver;
