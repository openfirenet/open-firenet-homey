# Feature matrix

Inventory from the Home Assistant integration at [`7d7922b60fd8028c65a2409e79926667625c02e3`](https://github.com/openfirenet/open-firenet-ha/tree/7d7922b60fd8028c65a2409e79926667625c02e3). The first table describes the implementation. The comparison records current V1 differences. [API mapping](API_MAPPING.md) lists wire details and compatibility evidence.

## Development build

| Surface         | Available behavior                                                                                                                                                                                                                                                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stove driver    | Manual IP/hostname pairing, duplicate protection, same-MAC repair, per-bridge polling settings, two standard temperature readings for diagnostics in addition to the room measurement, requested power, target, mode, heating power and live telemetry.                                                                                                 |
| MultiAir driver | Pair each installed fan separately, including owner-declared installations. Native on/off and zone assignment with a speed picker for Auto or levels 1–5 and a separate convection trim slider. Existing Flows still use the observed numeric speed percentage. See [decisions](DECISIONS.md#multiair-devices) for profile gating and removal behavior. |
| Flow triggers   | Stove event selector for requested power, operating state, ignition, heating, combustion, target reached, mode, power, faults, warning, hopper lid, bridge/stove link, Eco and schedule activation. Separate state-entry and threshold-crossing cards. MultiAir changes select power, speed/mode or trim.                                               |
| Flow conditions | Stove state, mode and status selectors, plus comparisons for room/target temperature, requested/actual heating power, pellet total and service countdown. MultiAir conditions cover power and Auto/manual mode. Use the below comparison for a service threshold.                                                                                       |
| Flow actions    | Native power and target actions, plus mode, heating power, schedule activation, setback, Eco, frost protection and target, room offset, thermostat power, bake target, and MultiAir Auto/manual, speed and trim. Unsupported profile/model combinations return a localized error.                                                                       |
| Schedule        | Set and clear slots with Flow or Advanced Flow. Use the stove or Open Firenet web interface for manual whole-week configuration.                                                                                                                                                                                                                        |
| Insights        | Native capability history for eligible measurements including temperatures, powers, runtime, fuel, service countdown, and fan readings. The reference installation passed its Phase 8 history checks.                                                                                                                                                   |

The **Target temperature reached** event compares two successive fresh room-temperature observations against the same observed setpoint and fires on an upward crossing, including a value equal to the setpoint. Requested power changes reflect the bridge setting. Combustion and heating are separate observations.

Automatic discovery is unavailable with the current firmware announcement and the SDK's stable discovery identity requirement. There is no Home Assistant Schedule-helper import, separate file diagnostics export or external room sensor selection. Bridge 5.0.0 through 5.4.0 writes are restricted to the exact [reviewed release and mainboard combinations](COMPATIBILITY.md). Text-link 2.26 and 2.27 retain core writes. V28 extended writes require the complete control frame. A compatible state response can still be monitored when writes are unavailable. See the [test plan](HARDWARE_TEST_PLAN.md) for physical verification.

## Diagnostic Flows

The [diagnostic Flow guide](USER_GUIDE.md#diagnostic-notifications) lists the dedicated error, specific error, warning and out-of-pellets triggers and their tokens. Existing stove event selections cover error clearing and pellet hopper lid transitions. Existing status selections cover active errors and lid state. Specific error and out-of-pellets conditions use fresh connected observations.

## Heating schedule Flows

See the [user guide](USER_GUIDE.md#flow-and-advanced-flow-examples) for supported slot selection, time syntax, Logic tags, overlap and external edits.

## Home Assistant comparison

| Area                       | Homey V1 behavior                                                                                                                                  |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pairing and monitoring     | Manual address pairing, same-MAC repair, independent bridges and per-bridge polling.                                                               |
| Stove controls and sensors | Native requested power and target temperature, mode and heating power. Advanced controls and telemetry depend on the bridge and mainboard profile. |
| MultiAir                   | Pair installed positions as separate devices, including supported owner-declared installations.                                                    |
| Scheduling                 | Set, clear and activate native schedule slots through Flow or Advanced Flow. Whole-week editing remains on the stove and bridge web interface.     |
| Automation and history     | Device-scoped Flow cards, Advanced Flow and native Insights for eligible measurements.                                                             |
| Scope differences          | Home Assistant Schedule helper import, external room sensor selection, diagnostics export and firmware administration are outside Homey V1.        |

## Reference review

- Reviewed README, API, coordinator, constants, config flow, climate, sensor, binary sensor, switch, number, fan, schedule, time, button and diagnostics. Also inspected device registration and update integration. The source contains newer raw diagnostics and legacy restrictions absent from the README’s entity tables. [README](https://github.com/openfirenet/open-firenet-ha/blob/7d7922b60fd8028c65a2409e79926667625c02e3/README.md) · [Integration source](https://github.com/openfirenet/open-firenet-ha/tree/7d7922b60fd8028c65a2409e79926667625c02e3/custom_components/open_firenet)
- Read upstream test cases for identity, models, reconfiguration, command refresh and refusal, malformed UTF-8, sensors, Eco, schedules and localization. [HA tests](https://github.com/openfirenet/open-firenet-ha/tree/7d7922b60fd8028c65a2409e79926667625c02e3/tests) · [Firmware tests](https://github.com/openfirenet/open-firenet/tree/b85993c33e53a8896e521c60b58d7a978f1681ab/test)
- Reviewed `strings.json` and the five locale catalogs for configuration, options, error text, entity names and all 12 state keys. Homey V1 ships original English and French strings. [HA translations](https://github.com/openfirenet/open-firenet-ha/tree/7d7922b60fd8028c65a2409e79926667625c02e3/custom_components/open_firenet/translations)
