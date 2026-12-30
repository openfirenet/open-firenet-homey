const bridgeVersionsWithoutLinkFlag = new Set([
  '5.0.0',
  '5.1.0',
  '5.2.0',
  '5.3.0',
]);
export const LATEST_REVIEWED_BRIDGE_VERSION = '6.0.0';

export function isNewerBridgeFirmware(version: unknown) {
  if (
    typeof version !== 'string' ||
    !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)
  )
    return false;
  const current = version.split('.').map(BigInt);
  const latest = LATEST_REVIEWED_BRIDGE_VERSION.split('.').map(BigInt);
  const difference = current.findIndex((part, index) => part !== latest[index]);
  const observedPart = current[difference];
  const reviewedPart = latest[difference];
  return (
    observedPart !== undefined &&
    reviewedPart !== undefined &&
    observedPart > reviewedPart
  );
}
const baseControls = new Set([
  'on',
  'mode',
  'target_temperature',
  'power_percent',
]);
const heatingControls = new Set([
  'heating_times_active',
  'setback_temperature',
  'frost_protection_active',
  'frost_protection_temperature',
]);

export interface StoveCompatibilityState {
  bridge: { firmwareVersion: string | null };
  stove: {
    connected: boolean | null;
    numericLink: boolean | null;
    mainboardVersion: string | null;
    versionProfile: string | null;
    controlRecordCount: number | null;
    brand: string | null;
    modelId: number | null;
  };
  controls: { thermostatPowerLevel: number | null };
}

function writeProfile(state: StoveCompatibilityState) {
  const { bridge, stove } = state;
  if (
    !['5.4.0', LATEST_REVIEWED_BRIDGE_VERSION].includes(
      bridge.firmwareVersion ?? '',
    ) &&
    !isNewerBridgeFirmware(bridge.firmwareVersion) &&
    !bridgeVersionsWithoutLinkFlag.has(bridge.firmwareVersion ?? '')
  )
    return null;
  if (stove.numericLink === true && stove.mainboardVersion === '2.25')
    return 'numeric';
  if (stove.numericLink !== false) return null;
  if (
    stove.versionProfile === 'V1' &&
    ['2.26', '2.27'].includes(stove.mainboardVersion ?? '')
  )
    return 'legacy';
  if (stove.versionProfile === 'V28' && stove.mainboardVersion === '2.28')
    return 'v28';
  if (stove.versionProfile === 'V3' && stove.mainboardVersion === '2.29')
    return 'v3';
  return null;
}

export function writeAvailability(
  state: StoveCompatibilityState,
  feature: string,
) {
  if (state.stove.connected !== true) return 'unavailable';
  const profile = writeProfile(state);
  if (!profile) return 'unknown';
  const { bridge, stove } = state;
  const extended = profile === 'v28' || profile === 'v3';
  let supported = baseControls.has(feature);
  if (heatingControls.has(feature) || feature === 'schedule')
    supported = extended || profile === 'numeric';
  if (['multiair', 'room_temperature_offset', 'eco_mode'].includes(feature))
    supported = extended;
  if (feature === 'thermostat_power_level')
    supported =
      (extended || profile === 'numeric') &&
      (['5.4.0', LATEST_REVIEWED_BRIDGE_VERSION].includes(
        bridge.firmwareVersion ?? '',
      ) ||
        (isNewerBridgeFirmware(bridge.firmwareVersion) &&
          [1, 2, 3, 4].includes(state.controls.thermostatPowerLevel ?? 0)));
  if (feature === 'bake_target_temperature')
    supported =
      profile === 'v3' && stove.brand === 'RIKA' && stove.modelId === 23;
  if (!supported) return 'unsupported';
  if (
    profile === 'v28' &&
    (stove.controlRecordCount ?? 0) < (baseControls.has(feature) ? 5 : 32)
  )
    return 'unavailable';
  if (
    profile === 'v28' &&
    feature === 'thermostat_power_level' &&
    (stove.controlRecordCount ?? 0) < 33
  )
    return 'unavailable';
  return 'supported';
}

export function numericLinkFromScheduleCapacity(
  firmwareVersion: string | null,
  slotsPerDay: unknown,
) {
  if (!bridgeVersionsWithoutLinkFlag.has(firmwareVersion ?? '')) return null;
  // These releases serialize the capacity directly from the active link.
  if (slotsPerDay === 1) return true;
  return slotsPerDay === 2 ? false : null;
}
