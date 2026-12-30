# Changelog

## 0.3.1

- Configure, rotate or remove the Open Firenet password from the stove’s Advanced settings.

## Unreleased

- Store bridge credentials internally and configure them during pairing or Repair. Migrate saved passwords before retiring the legacy settings field.

- Migrate the application and regression suite to strict TypeScript using the official Homey SDK types. Preserve the CommonJS runtime and existing Homey device and Flow contracts.

- Support firmware 6.0.0 with or without the bridge web password and warn once per bridge and version when using its profile on newer stable firmware. Commands still require a compatible mainboard and link.

- Add Flow and Advanced Flow alerts with raw codes and localized descriptions for stove errors and warnings. Add specific error matching and a dedicated trigger and condition for the firmware-reported out-of-pellets fault. Keep existing error-clear and pellet hopper lid events.

## 0.1.0 (unpublished)

- Monitor and control compatible RIKA and ANIMO stoves locally through Open Firenet. Pair and repair native Homey devices by bridge identity, with independently monitored bridges.
- Add separate devices for installed MultiAir fans. Control power, Auto and manual speed, and convection trim.
- Use Flow and Advanced Flow for stove and fan settings, state and connectivity notifications, and setting or clearing weekly heating slots.
- Follow temperatures, heating power, pellet use, runtime and maintenance in Homey Insights where supported.
- Use profile-gated writes on the five reviewed bridge releases from 5.0.0 through 5.4.0. Compatible unverified configurations can remain read-only. See the [compatibility matrix](docs/COMPATIBILITY.md).
- Use the app in English or French with official Open Firenet artwork and a bilingual Store listing.

The reference PARO with V28, bridge 5.3.0 and two MultiAir fans was physically validated. Other combinations have the evidence described in the compatibility matrix. Use manual pairing on a trusted LAN. Bridge settings and acknowledgements can precede physical execution. External schedule edits can race with Homey edits.

Development findings and validation are recorded in the [engineering audit](docs/ENGINEERING_AUDIT.md), [decision log](docs/DECISIONS.md) and [hardware record](docs/HARDWARE_TEST_PLAN.md). The application version remains `0.1.0`; the owner approved these notes for the release candidate.
