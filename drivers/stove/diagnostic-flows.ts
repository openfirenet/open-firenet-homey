const NO_PELLETS = 0x1;
const sharedErrors: readonly DiagnosticBit[] = [
  [NO_PELLETS, 'no_pellets'],
  [0x8, 'ignition_failed'],
];
const sharedWarnings: readonly DiagnosticBit[] = [
  [0x1, 'room_sensor_lost'],
  [0x2, 'hopper_open'],
];

function mask(value: unknown) {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= -0x80000000 &&
    value <= 0xffffffff
    ? value >>> 0
    : null;
}

function activeErrorMask(stove: NormalizedState['stove']) {
  if (stove.hasError === false) return 0;
  const reported = mask(stove.errorCode);
  return stove.hasError === true && reported !== 0 ? reported : null;
}

function errorBits(stove: NormalizedState['stove']): readonly DiagnosticBit[] {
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

function describe(
  homey: HomeyContext,
  code: number | null,
  bits: readonly DiagnosticBit[],
) {
  return code === null
    ? ''
    : bits
        .filter(([bit]) => (code & bit) !== 0)
        .map(([, key]) => homey.__(`diagnostics.${key}`))
        .join(', ');
}

function searchErrors(homey: HomeyContext, query: string) {
  const search = query.trim().toLowerCase();
  const matches: ErrorSelection[] = sharedErrors
    .map(([bit, key]) => ({
      name: `${homey.__(`diagnostics.${key}`)} (${bit})`,
      bit,
    }))
    .filter(({ name }) => name.toLowerCase().includes(search));
  const code = /^-?\d{1,10}$/.test(search) ? Number(search) : null;
  if (code !== null && mask(code))
    matches.push({ name: homey.__('diagnostics.exact_code', { code }), code });
  return matches;
}

function matchesError(maskValue: number | null, selection: unknown) {
  if (!selection || typeof selection !== 'object') return false;
  const selectedBit = 'bit' in selection ? selection.bit : undefined;
  if (
    typeof selectedBit === 'number' &&
    sharedErrors.some(([bit]) => selectedBit === bit)
  )
    return ((maskValue ?? 0) & selectedBit) !== 0;
  const exact = mask('code' in selection ? selection.code : null);
  return exact !== null && exact !== 0 && maskValue === exact;
}

export function registerDiagnosticFlows(
  homey: HomeyContext,
  linkedState: (device: StoveDevice) => NormalizedState | null,
) {
  const specificTrigger = homey.flow.getDeviceTriggerCard(
    'stove_specific_error',
  );
  const specificCondition = homey.flow.getConditionCard(
    'stove_specific_error_active',
  );
  for (const card of [specificTrigger, specificCondition])
    card.registerArgumentAutocompleteListener('error', async (query: string) =>
      searchErrors(homey, query),
    );
  specificTrigger.registerRunListener(
    (
      { error }: { error: unknown },
      state: { errorMask: number; previousError: number | null },
    ) =>
      matchesError(state.errorMask, error) &&
      !matchesError(state.previousError, error),
  );
  specificCondition.registerRunListener(
    ({ device, error }: { device: StoveDevice; error: unknown }) =>
      matchesError(requireErrorMask(homey, linkedState(device)), error),
  );
  homey.flow
    .getConditionCard('stove_out_of_pellets_active')
    .registerRunListener(
      ({ device }: { device: StoveDevice }) =>
        (requireErrorMask(homey, linkedState(device)) & NO_PELLETS) !== 0,
    );
}

function requireErrorMask(homey: HomeyContext, state: NormalizedState | null) {
  const value = state ? activeErrorMask(state.stove) : null;
  if (value === null) throw new Error(homey.__('diagnostics.unavailable'));
  return value;
}

export function triggerDiagnosticFlows(
  device: StoveDevice,
  snapshot: BridgeSnapshot,
  previous: NormalizedState | null,
) {
  if (
    !previous ||
    !snapshot.fresh ||
    snapshot.stoveConnected !== true ||
    !snapshot.state
  )
    return [];
  const { homey } = device;
  const before = previous.stove;
  const after = snapshot.state.stove;
  const previousError = activeErrorMask(before);
  const errorMask = activeErrorMask(after);
  const trigger = (id: string, tokens: DiagnosticTokens, state: object) =>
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
      ...(errorMask !== null &&
        after.errorCode !== null && { error_code: after.errorCode }),
      ...(after.errorSubCode !== null &&
        Number.isInteger(after.errorSubCode) &&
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
      errorMask !== null &&
      (errorMask & NO_PELLETS) !== 0
    )
      pending.push(trigger('stove_out_of_pellets', tokens, {}));
  }
  const previousWarning = mask(before.warningCode);
  const warning = mask(after.warningCode);
  if (
    previousWarning !== null &&
    warning !== null &&
    after.warningCode !== null &&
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
import type StoveDevice = require('./device');
import type { BridgeSnapshot } from '../../lib/bridge-coordinator';
import type { NormalizedState } from '../../lib/normalize-state';

type HomeyContext = Pick<StoveDevice['homey'], 'flow' | '__'>;
type DiagnosticBit = readonly [bit: number, label: string];
type ErrorSelection = { name: string } & ({ bit: number } | { code: number });
type DiagnosticTokens = Record<string, number | string>;
