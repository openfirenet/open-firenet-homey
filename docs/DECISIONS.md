# Decisions

## Approved scope

| Decision                                                      | Consequence                                                                                                                                                                                     |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SDK v3, modern JavaScript, Homey Pro, local-first             | Run LAN requests inside the Homey app. V1 uses REST exclusively with no MQTT or external cloud dependency.                                                                                      |
| One stove device, optional MultiAir devices, multiple bridges | Share one state coordinator per physical bridge. Maintain separate lifecycles and command ordering per bridge.                                                                                  |
| Discovery and manual fallback                                 | Support discovery where firmware allows, and IP/hostname pairing and repair. Detect stove model, mainboard version, bridge firmware and model-dependent capabilities.                           |
| Configurable polling with immediate refresh                   | Refresh after successful writes. Two seconds is a provisional default until measured.                                                                                                           |
| Homey-native user experience                                  | Use native capabilities where appropriate, comprehensive Flow cards including Advanced Flow, Insights and weekly scheduling through Flow. Cover English and French.                             |
| Release boundary                                              | Exclude MQTT, firmware updates, OTA, release checks, bridge restart/reset, pellet stock, heating costs and additional stove management. Display installed firmware and check API compatibility. |

## Provisional implementation choices

| Choice                                                    | Validation or approval needed                                                                                                                                                   |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `org.openfirenet.homey` and display name `Open Firenet`   | CLI accepts reverse-domain syntax. Confirm ownership, availability and maintainer approval. The Store forbids Homey/Athom trademarks in display names.                          |
| AGPL-3.0-only and official artwork authorized             | Copyright 2026 Open Firenet contributors. The author name is approved. Publishing account and application ID ownership remain pending. See the [release checklist](RELEASE.md). |
| Node 22 runtime, CommonJS, Homey ≥12.9.0, Node 24 for CLI | Keep the Node 22 runtime floor for local SDK v3 apps. Validate supported Homey hardware separately.                                                                             |
| Factory station MAC as bridge identity                    | Test two bridges with fixed mDNS names, DHCP renewal, Wi-Fi and Ethernet. Agree on identity for missing-MAC payloads and replacement hardware.                                  |
| Bridge 5.4.0 as initial research/test baseline            | Choose the V1 minimum bridge version and legacy stove profile matrix from evidence. Gate controls on verified support and readback.                                             |
| Native controls and optional fan devices                  | Confirm native fan UX, actual fan count and owner override. Confirm external room sensor display and permissions.                                                               |
| Explicit `503 stove_not_ready` returned to user           | Verify numeric-link readback and partial/no-op schedule responses. Reconsider a single retry only if hardware testing demonstrates a benefit.                                   |
| Provisional two-second polling interval                   | Compare slower intervals under real concurrent load. Agree on polling bounds, timeout, backoff and stale thresholds after measurement.                                          |

See [API mapping](API_MAPPING.md) for upstream revisions and discrepancies, and [architecture](ARCHITECTURE.md) for platform constraints.

## Polling defaults

The coordinator defaults to two seconds between completed reads, configurable from one to 60 seconds. Each request has the REST client's five-second default deadline. Failures double the delay with up to 25% jitter and a 60-second ceiling. A successful read resets the delay. A failed observation immediately invalidates freshness. Observations also expire after the greater of ten seconds or twice the polling interval. These values remain provisional until hardware testing.

## Heating schedule scope

Homey configures heating schedules through Flow and Advanced Flow. Manual whole-week configuration remains available directly on the stove and through the Open Firenet web interface. The owner withdrew the dedicated Homey editor from V1 because these paths cover schedule configuration.

## Command confirmation

The command queue allows eight pending requests per bridge, including the active request, and expires requests that have waited more than ten seconds before execution. State is refreshed before dispatch and the configured MAC must match. Commands wait for up to five bridge observations, spaced by 750 ms after each completed observation, with each HTTP operation subject to the client deadline. Report matching settings as bridge-reported because the firmware cache can precede physical readback. Acknowledgement alone cannot establish combustion or physical execution. All refusals and transport failures are returned without replay. Write compatibility uses the five exact source-reviewed bridge versions 5.0.0 through 5.4.0 and explicit stove profiles. Earlier versions and unreviewed newer releases stay read-only when the response is compatible. See the [compatibility audit](COMPATIBILITY.md). V28 extended writes require 32 valid positional records. The bridge retains final authority over text synchronization. See the [reference matrix](REFERENCE_HARDWARE.md).

## Bridge address discovery

Pairing uses manual address entry. The firmware advertises a generic HTTP service and fixed hostname without a bridge-specific TXT identifier. Homey's official mDNS strategy needs a stable, unique result ID. MAC/OUI discovery cannot distinguish this firmware from other ESP32 products. A successful pairing verifies the product and station MAC through a read-only state request. DHCP address changes can be repaired by entering the new address. The repair verifies the same MAC before persisting the address. A hostname works when Homey can resolve it on the LAN. [Homey discovery](https://apps.developer.homey.app/wireless/wi-fi/discovery)

## MultiAir devices

Owners select the installed fan positions while pairing. Supported brand/model combinations and an explicit stove setting enable the pairing choices. Fan fields alone provide no evidence of installed hardware. Fan writes support gated V28 and 2.29 V3 on the five reviewed bridge releases. Removing the paired stove leaves its Homey fan entries unavailable and detaches them from monitoring. Remove those entries or restart the app after pairing the same bridge again to restore them.

The Auto boolean used a `toggle`, the same component family as power, and Homey placed it with the power controls on the reference device. The SDK documents an enum `picker`, numeric `slider` and `uiComponent: null`, with no documented way to assign arbitrary capabilities to a shared tab or disable a control based on another capability. The device keeps a native power toggle, a fan speed picker with Auto and levels 1–5, and a separate trim slider. Selecting a level sets manual mode by writing that level alone. [Homey UI components](https://apps.developer.homey.app/the-basics/devices/capabilities#ui-components)

Existing fan devices add the picker once on startup through `hasCapability` and `addCapability`. The legacy Auto and numeric speed capabilities remain synchronized and available to the existing Flow actions and history, with their native UI components hidden. A fan remembers the last valid manual level from observed bridge state, including changes outside Homey. A Flow switching from Auto to Manual restores that level, or uses level 1 when no manual level has been observed. No pairing, zone or Flow migration is required. [Homey Device SDK](https://apps-sdk-v3.developer.homey.app/Device.html)

## Localization and measurement history

Measurement history uses Homey's capability Insights. Local counters, temperatures, heating percentages and MultiAir readings use their reported units. Diagnostic codes, uptime and metadata skip history. Capability updates publish observed value changes and clear missing or stale values. The owner verified the Phase 8 histories on the reference setup. Verify history gaps during disconnection separately. [Homey capability options](https://apps.developer.homey.app/the-basics/devices/capabilities#capability-options)

## Dashboard scope and runtime

Custom dashboard widgets are excluded from V1 to keep the integration focused on native devices, automation and telemetry. The previous implementation is available in [the widget redesign commit](https://github.com/openfirenet/open-firenet-homey/commit/c6931d79e95e0af7fe72f0992950d49bbbb3f192).

The widget SDK had its own Homey 12.3.0 minimum. The app retains its provisional Homey 12.9.0 minimum for Node.js 22 because the coordinator uses `Promise.withResolvers()`. Native device and automation features continue to use the local SDK v3 platform. [Widget requirements](https://apps.developer.homey.app/the-basics/widgets) · [App runtime](https://apps.developer.homey.app/the-basics/app#nodejs)

## V1 languages

English is canonical and French is the second V1 language. Homey falls back to English for both locale keys and manifest text. The operating-state Flow token looks up the active language and uses its English value if unavailable. The owner withdrew German, Italian, Spanish and Dutch after Phase 8 translation review. Additional languages may be added through reviewed contributions. [Homey internationalization](https://apps.developer.homey.app/the-basics/app/internationalization)

The owner approved the wording of the French locale catalog in commit `68ed5463341f0db871288ab516116d6ecc7fa25a`. French Compose labels and on-device presentation still need review. Compare the PARO labels for flame start, burn-off, log check and reloading with the stove display. Confirm manufacturer terms for insertion motor/current on ANIMO models, MultiAir trim and thermostat power level. Review the visibility of Flow arguments and the distinction between requested on/off, ignition and actual combustion. [RIKA PARO terminology](https://www.rika.fr/paro)

## TypeScript and Homey compilation

OFH-030 uses TypeScript 5.9.3, the official Homey SDK types 1.8.5 and Homey CLI 4.6.4. The application uses CommonJS on Homey Node.js 22. Runtime validation still owns firmware response compatibility because compile-time types cannot validate JSON. Strict checking includes indexed access checks and unknown catch bindings. Exact optional property typing is deferred because existing SDK-facing option objects pass explicit undefined values.
