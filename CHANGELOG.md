# Changelog

## Unreleased

- Adopt the official Open Firenet artwork and project terminology for the app and bilingual Store listing. Retain the existing driver and capability artwork.

- Enable profile-gated controls and schedule changes on bridge firmware 5.0.0, 5.1.0 and 5.2.0 after reviewing the released REST handlers. Keep unknown releases read-only when their state is compatible.

- Limit V1 to English and French. Homey falls back to English for other languages.

- Remove custom dashboard widgets from V1. Native device tiles, Flow, Advanced Flow and Insights remain available.

- Remove the dedicated Homey weekly schedule editor. Schedule Flow and Advanced Flow actions remain available, and the stove and Open Firenet web interface provide manual whole-week configuration.

- Set or clear native heating slots from Flow and Advanced Flow for individual days, weekdays, weekends or every day.
- Separate MultiAir power from speed regulation with a native Auto and manual speed picker. Existing MultiAir Flow cards retain their references and the Manual action restores the last observed manual level.
- Establish the Homey Apps SDK v3 skeleton and local and CI quality checks.
- Document the firmware contract, Home Assistant feature inventory, Homey platform constraints and implementation plan.
- Add a cancellable read-only REST client and normalize bridge and stove state independently of Homey.
- Require a recognized bridge product label, cap REST response bodies, and suppress stove readings without a confirmed link.
- Share completion-based polling and bounded command execution across devices, with explicit acknowledgement and bridge readback outcomes.
- Pair and repair a thermostat-style stove by verified MAC, with configurable polling and optional separate MultiAir fan devices.
- Add device-scoped Flow cards, weekly schedules and Insights.
- Validate the application with two simulated bridges and provide a supervised hardware test plan.
