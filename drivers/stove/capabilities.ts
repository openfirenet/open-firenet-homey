import type { NormalizedState } from '../../lib/normalize-state';

export const commandKeys = Object.freeze({
  onoff: 'on',
  target_temperature: 'target_temperature',
  operating_mode: 'mode',
  heating_power: 'power_percent',
});

export function stoveCapabilities(snapshot: {
  state: NormalizedState | null;
  fresh: boolean;
  bridgeReachable: boolean | null;
  stoveConnected: boolean | null;
}) {
  const state = snapshot.fresh ? snapshot.state : null;
  const bridge = state?.bridge;
  const linked = snapshot.stoveConnected === true ? state : null;
  return {
    bridge_reachable: snapshot.bridgeReachable,
    stove_connected: snapshot.stoveConnected,
    bridge_firmware: bridge?.firmwareVersion,
    bridge_uptime: bridge?.uptimeSeconds,
    measure_signal_strength: bridge?.network.wifiRssiDbm,
    onoff: linked?.controls.requestedOn,
    target_temperature: linked?.controls.targetTemperatureC,
    operating_mode: linked?.controls.operatingMode,
    heating_power: linked?.controls.heatingPowerPercent,
    eco_eligible: linked?.controls.ecoModePossible,
    insertion_motor: linked?.telemetry.insertionMotorPerMille,
    insertion_current: linked?.telemetry.insertionMotorCurrent,
    alarm_generic: linked?.stove.hasError,
    alarm_contact: linked?.stove.hopperLidOpen,
    stove_state: linked?.stove.operatingState,
    combustion_active: linked?.stove.isBurning,
    external_request: linked?.stove.externalRequest,
    error_code: linked?.stove.errorCode,
    error_subcode: linked?.stove.errorSubCode,
    warning_code: linked?.stove.warningCode,
    stove_firmware: linked?.stove.mainboardVersion,
    stove_brand: linked?.stove.brand,
    stove_model: linked?.stove.modelName,
    measure_temperature: linked?.telemetry.roomTemperatureC,
    'measure_temperature.combustion': linked?.telemetry.combustionTemperatureC,
    'measure_temperature.board': linked?.telemetry.mainboardTemperatureC,
    actual_heating_power: linked?.telemetry.actualHeatingPowerPercent,
    pellets_consumed: linked?.telemetry.pelletsConsumedKg,
    pellet_hours: linked?.telemetry.pelletOperatingHours,
    log_runtime: linked?.telemetry.splitLogOperatingMinutes,
    service_countdown: linked?.telemetry.serviceCountdownKg,
    ignition_count: linked?.telemetry.ignitionCount,
    cycle_count: linked?.telemetry.onOffCycleCount,
    draft_fan_speed: linked?.telemetry.draftFanRpm,
    auger_speed: linked?.telemetry.augerRpm,
    air_flaps: linked?.telemetry.airFlapsPercent,
    air_flaps_target: linked?.telemetry.airFlapsTargetPercent,
  };
}
