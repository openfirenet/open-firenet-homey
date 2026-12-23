const NO_PELLETS = 0x1;
const sharedErrors = [
  [NO_PELLETS, 'no_pellets'],
  [0x8, 'ignition_failed'],
];
const sharedWarnings = [
  [0x1, 'room_sensor_lost'],
  [0x2, 'hopper_open'],
];

function mask(value) {
  return Number.isInteger(value) && value >= -0x80000000 && value <= 0xffffffff
    ? value >>> 0
    : null;
}

function activeErrorMask(stove) {
  if (stove.hasError === false) return 0;
  const reported = mask(stove.errorCode);
  return stove.hasError === true && reported !== 0 ? reported : null;
}

function errorBits(stove) {
  if (stove.numericLink === true)
    return [...sharedErrors, [0x2, 'hopper_open'], [0x4, 'door_open']];
  if (stove.numericLink === false)
    return [
      ...sharedErrors,
      [0x2, 'room_sensor_fault'],
      [0x10, 'hopper_open'],
      [0x20, 'door_open'],
    ];
  return sharedErrors;
}

function describe(homey, code, bits) {
  return code === null
    ? ''
    : bits
        .filter(([bit]) => (code & bit) !== 0)
        .map(([, key]) => homey.__(`diagnostics.${key}`))
        .join(', ');
}

function searchErrors(homey, query) {
  const search = query.trim().toLowerCase();
  const matches = sharedErrors
    .map(([bit, key]) => ({
      name: `${homey.__(`diagnostics.${key}`)} (${bit})`,
      bit,
    }))
    .filter(({ name }) => name.toLowerCase().includes(search));
  const code = /^-?\d{1,10}$/.test(search) ? Number(search) : null;
  if (mask(code))
    matches.push({ name: homey.__('diagnostics.exact_code', { code }), code });
  return matches;
}

function matchesError(maskValue, selection) {
  if (sharedErrors.some(([bit]) => selection?.bit === bit))
    return (maskValue & selection.bit) !== 0;
  const exact = mask(selection?.code);
  return exact !== null && exact !== 0 && maskValue === exact;
}

function registerDiagnosticFlows(homey, linkedState) {
  const specificTrigger = homey.flow.getDeviceTriggerCard(
    'stove_specific_error',
  );
  const specificCondition = homey.flow.getConditionCard(
    'stove_specific_error_active',
  );
  for (const card of [specificTrigger, specificCondition])
    card.registerArgumentAutocompleteListener('error', (query) =>
      searchErrors(homey, query),
    );
  specificTrigger.registerRunListener(
    ({ error }, state) =>
      matchesError(state.errorMask, error) &&
      !matchesError(state.previousError, error),
  );
  specificCondition.registerRunListener(({ device, error }) =>
    matchesError(requireErrorMask(homey, linkedState(device)), error),
  );
  homey.flow
    .getConditionCard('stove_out_of_pellets_active')
    .registerRunListener(
      ({ device }) =>
        (requireErrorMask(homey, linkedState(device)) & NO_PELLETS) !== 0,
    );
}

function requireErrorMask(homey, state) {
  const value = state ? activeErrorMask(state.stove) : null;
  if (value === null) throw new Error(homey.__('diagnostics.unavailable'));
  return value;
}

function triggerDiagnosticFlows(device, snapshot, previous) {
  if (!previous || !snapshot.fresh || snapshot.stoveConnected !== true)
    return [];
  const { homey } = device;
  const before = previous.stove;
  const after = snapshot.state.stove;
  const previousError = activeErrorMask(before);
  const errorMask = activeErrorMask(after);
  const trigger = (id, tokens, state) =>
    homey.flow.getDeviceTriggerCard(id).trigger(device, tokens, state);
  const pending = [];
  if (
    after.hasError === true &&
    (before.hasError === false ||
      (before.hasError === true &&
        previousError !== null &&
        errorMask !== null &&
        previousError !== errorMask))
  ) {
    const tokens = {
      ...(errorMask !== null && { error_code: after.errorCode }),
      ...(Number.isInteger(after.errorSubCode) &&
        after.errorSubCode !== 0 && {
          error_subcode: after.errorSubCode,
        }),
      error_message: describe(homey, errorMask, errorBits(after)),
    };
    pending.push(trigger('stove_error_detected', tokens, {}));
    if (errorMask !== null && errorMask !== 0)
      pending.push(
        trigger('stove_specific_error', tokens, { errorMask, previousError }),
      );
    if (
      previousError !== null &&
      (previousError & NO_PELLETS) === 0 &&
      (errorMask & NO_PELLETS) !== 0
    )
      pending.push(trigger('stove_out_of_pellets', tokens, {}));
  }
  const previousWarning = mask(before.warningCode);
  const warning = mask(after.warningCode);
  if (
    previousWarning !== null &&
    warning !== null &&
    (warning & ~previousWarning) !== 0
  ) {
    pending.push(
      trigger(
        'stove_warning_detected',
        {
          warning_code: after.warningCode,
          warning_message: describe(homey, warning, sharedWarnings),
        },
        {},
      ),
    );
  }
  return pending;
}

module.exports = { registerDiagnosticFlows, triggerDiagnosticFlows };
