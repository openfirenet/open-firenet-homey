# Changelog

## Unreleased

- Redesign the three dashboard widgets with an interactive thermostat dial, compact stove status and a fault-led diagnostic overview. Refresh the light and dark previews from the rendered widgets.

- Remove the dedicated Homey weekly schedule editor. Schedule Flow and Advanced Flow actions remain available, and the stove and Open Firenet web interface provide manual whole-week configuration.

- Set or clear native heating slots from Flow and Advanced Flow for individual days, weekdays, weekends or every day.
- Separate MultiAir power from speed regulation with a native Auto and manual speed picker. Existing MultiAir Flow cards retain their references and the Manual action restores the last observed manual level.
- Establish the Homey Apps SDK v3 skeleton and local and CI quality checks.
- Document the firmware contract, Home Assistant feature inventory, Homey platform constraints and implementation plan.
- Add a cancellable read-only REST client and normalize bridge and stove state independently of Homey.
- Require a recognized bridge product label, cap REST response bodies, and suppress stove readings without a confirmed link.
- Share completion-based polling and bounded command execution across devices, with explicit acknowledgement and bridge readback outcomes.
- Pair and repair a thermostat-style stove by verified MAC, with configurable polling and optional separate MultiAir fan devices.
- Add device-scoped Flow cards, weekly schedules, Insights and three dashboard widgets in six languages.
- Validate the application with two simulated bridges and provide a supervised hardware test plan.
