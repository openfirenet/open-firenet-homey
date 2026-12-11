const { OpenFirenetError } = require('./open-firenet-error');

const boolean = (value) => typeof value === 'boolean';
const stepped = (min, max, step) => (value) => {
  if (!Number.isFinite(value) || value < min || value > max) return false;
  const increments = (value - min) / step;
  return Math.abs(increments - Math.round(increments)) < 1e-9;
};

const controls = Object.freeze({
  on: boolean,
  mode: (value) => ['manual', 'auto', 'comfort'].includes(value),
  target_temperature: stepped(14, 28, 1),
  power_percent: stepped(30, 100, 5),
  heating_times_active: boolean,
  setback_temperature: stepped(10, 25, 0.5),
  frost_protection_active: boolean,
  frost_protection_temperature: stepped(4, 10, 1),
  room_temperature_offset: stepped(-4, 4, 0.1),
  thermostat_power_level: stepped(1, 4, 1),
  bake_target_temperature: stepped(130, 340, 5),
  eco_mode: boolean,
  convection_fan1_active: boolean,
  convection_fan2_active: boolean,
  convection_fan1_level: stepped(0, 5, 1),
  convection_fan2_level: stepped(0, 5, 1),
  convection_fan1_area: stepped(-30, 30, 5),
  convection_fan2_area: stepped(-30, 30, 5),
});

const SCHEDULE_SLOT = /^heatTime(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[12]$/;
const PACKED_TIME_BASE = 10000;
const END_OF_DAY = 2400;

function isClockTime(hhmm) {
  const hours = Math.floor(hhmm / 100);
  const minutes = hhmm % 100;
  return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59;
}

function validSlot(value) {
  if (!Number.isSafeInteger(value) || value < 0) return false;
  if (value === 0) return true;
  const start = Math.floor(value / PACKED_TIME_BASE);
  const end = value % PACKED_TIME_BASE;
  return (
    isClockTime(start) &&
    (isClockTime(end) || end === END_OF_DAY) &&
    end > start
  );
}

function commandEntries(command, schedule = false) {
  const entries =
    command && typeof command === 'object' && !Array.isArray(command)
      ? Object.entries(command)
      : [];
  if (
    entries.length === 0 ||
    entries.some(([key, value]) =>
      schedule
        ? !SCHEDULE_SLOT.test(key) || !validSlot(value)
        : !Object.hasOwn(controls, key) || !controls[key](value),
    )
  ) {
    throw new OpenFirenetError('invalid_command', 'Invalid bridge command.');
  }
  return entries;
}

module.exports = { commandEntries, SCHEDULE_SLOT, PACKED_TIME_BASE };
