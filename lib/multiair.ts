import {
  writeAvailability,
  type StoveCompatibilityState,
} from './stove-compatibility';

const modelIds = {
  RIKA: new Set([4, 13, 17, 22, 23, 25, 26, 29]),
  ANIMO: new Set([1, 5, 6]),
};

export function supportsMultiAir(
  state: StoveCompatibilityState,
  override?: unknown,
) {
  const { stove } = state;
  return (
    writeAvailability(state, 'multiair') === 'supported' &&
    (stove.brand === 'RIKA' || stove.brand === 'ANIMO') &&
    (override === true ||
      (stove.modelId !== null && modelIds[stove.brand].has(stove.modelId)))
  );
}

export function fanLevelFromSpeed(speed: unknown) {
  if (typeof speed !== 'number' || !Number.isFinite(speed)) return null;
  const level = Math.round(speed * 5);
  return level >= 1 && level <= 5 && Math.abs(speed - level / 5) < 1e-9
    ? level
    : null;
}
import type Homey = require('homey');
import type StoveDevice = require('../drivers/stove/device');

type FanStove = Pick<
  StoveDevice,
  | 'bridgeSnapshot'
  | 'bridgeConnection'
  | 'sendCommand'
  | 'getSetting'
  | 'getName'
  | 'getData'
>;

export function isFanStove(
  device: Homey.Device,
): device is Homey.Device & FanStove {
  return (
    'bridgeSnapshot' in device &&
    typeof device.bridgeSnapshot === 'function' &&
    'bridgeConnection' in device &&
    typeof device.bridgeConnection === 'function' &&
    'sendCommand' in device &&
    typeof device.sendCommand === 'function'
  );
}
