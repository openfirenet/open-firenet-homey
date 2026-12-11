const manifest = require('../app.json');
const {
  commandKeys,
  stoveCapabilities,
} = require('../drivers/stove/capabilities');
const { listStoves, pairedStove } = require('../drivers/stove/selection');
const { OpenFirenetError } = require('./open-firenet-error');
const { commandEntries } = require('./command-values');
const { canRequestStart } = require('./bridge-commands');
const { writeAvailability } = require('./stove-compatibility');

const fields = {
  status: [
    'measure_temperature',
    'target_temperature',
    'stove_state',
    'operating_mode',
    'combustion_active',
    'heating_power',
    'alarm_generic',
  ],
  control: [
    'measure_temperature',
    'target_temperature',
    'stove_state',
    'combustion_active',
  ],
  diagnostics: [
    'measure_temperature.combustion',
    'actual_heating_power',
    'pellet_hours',
    'service_countdown',
    'pellets_consumed',
    'measure_signal_strength',
    'bridge_firmware',
    'stove_firmware',
    'measure_temperature.board',
    'alarm_generic',
    'error_code',
    'warning_code',
    'bridge_reachable',
    'stove_connected',
  ],
};
const nativeLabels = new Set([
  'measure_temperature',
  'target_temperature',
  'alarm_generic',
  'measure_signal_strength',
]);

function registerStoveWidgets(homey) {
  for (const id of Object.keys(fields)) {
    homey.dashboards
      .getWidget(`stove_${id}`)
      .registerSettingAutocompleteListener('stove', async (query) =>
        listStoves(homey).filter(({ name }) =>
          name.toLowerCase().includes(query.toLowerCase()),
        ),
      );
  }
}

function describe(homey, language, id, value) {
  const use = (locales) => locales?.[language] ?? locales?.en;
  const capability = manifest.capabilities[id];
  const driver = manifest.drivers.find((item) => item.id === 'stove');
  const label = nativeLabels.has(id)
    ? homey.__(`widget.${id}`)
    : use(capability?.title ?? driver.capabilitiesOptions[id]?.title);
  let display = value ?? null;
  if (typeof value === 'boolean')
    display = homey.__(value ? 'widget.yes' : 'widget.no');
  if (capability?.type === 'enum')
    display =
      use(capability.values.find((entry) => entry.id === value)?.title) ?? null;
  if (Number.isFinite(value)) {
    const unit =
      id.startsWith('measure_temperature') || id === 'target_temperature'
        ? '°C'
        : use(capability?.units ?? driver.capabilitiesOptions[id]?.units);
    const formatted = new Intl.NumberFormat(language).format(value);
    display = unit ? `${formatted} ${unit}` : formatted;
  }
  return { id, label, display, value: value ?? null };
}

function readWidget(homey, id, view) {
  if (!id) return { status: 'choose_stove' };
  let stove;
  try {
    stove = pairedStove(homey, id);
  } catch (error) {
    if (!(error instanceof OpenFirenetError)) throw error;
    return { status: 'unavailable' };
  }
  const snapshot = stove.bridgeSnapshot();
  const name = stove.getName();
  if (!snapshot) return { name, status: 'unavailable' };
  const status =
    snapshot.bridgeReachable === false
      ? 'bridge_unreachable'
      : !snapshot.state
        ? 'loading'
        : !snapshot.fresh
          ? 'stale'
          : snapshot.stoveConnected === true
            ? 'live'
            : snapshot.stoveConnected === false
              ? 'disconnected'
              : 'unknown';
  const values = stoveCapabilities(snapshot);
  const language = homey.i18n.getLanguage();
  const rows = fields[view].map((field) =>
    describe(homey, language, field, values[field]),
  );
  const response = { name, status, rows, language };
  if (view === 'control') {
    const state = snapshot.state;
    response.controls = Object.fromEntries(
      Object.entries(commandKeys).map(([key, feature]) => [
        key,
        status === 'live' && writeAvailability(state, feature) === 'supported'
          ? (values[key] ?? null)
          : null,
      ]),
    );
    if (response.controls.onoff === false && !canRequestStart(state))
      response.controls.onoff = null;
    response.requestedOn = values.onoff ?? null;
    response.scheduleActive =
      status === 'live' ? state.controls.scheduleActive : null;
    response.modes = manifest.capabilities.operating_mode.values.map(
      ({ id: mode, title }) => ({
        id: mode,
        label: title[language] ?? title.en,
      }),
    );
  }
  return response;
}

async function sendWidgetCommand(homey, body) {
  if (
    typeof body?.control !== 'string' ||
    !Object.hasOwn(commandKeys, body.control)
  ) {
    throw new Error(homey.__('errors.invalid_command'));
  }
  const command = { [commandKeys[body.control]]: body.value };
  try {
    commandEntries(command);
  } catch (error) {
    throw new Error(homey.__('errors.invalid_command'), { cause: error });
  }
  let stove;
  try {
    stove = pairedStove(homey, body.id);
  } catch (error) {
    if (!(error instanceof OpenFirenetError)) throw error;
    throw new Error(homey.__('errors.connection'), { cause: error });
  }
  return stove.sendCommand(command);
}

module.exports = { registerStoveWidgets, readWidget, sendWidgetCommand };
