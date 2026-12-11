# Supervised hardware test plan

The development build passes local validation and automated simulation. Record the Homey model and firmware, bridge firmware, stove brand/model and mainboard version before testing. Use a trusted LAN. The bridge accepts unauthenticated HTTP, and a matching station MAC provides identity continuity without authenticating the responder.

Start with the owner's Homey Self-Hosted Server, RIKA PARO, bridge 5.3.0, mainboard 2.28 V28 and both installed MultiAir fans. Follow the [Self-Hosted Server setup](REFERENCE_HARDWARE.md#homey-self-hosted-server). Record when core controls and extended controls become available. Exercise each fan independently and verify Auto, manual speed and trim against the stove. Check PARO split-log states, both schedule slots, frost, offset and Eco eligibility. Keep bridge firmware at 5.3.0 for the reference trial.

## Owner-reported physical results

| Phase                                        | Checks passed                       |
| -------------------------------------------- | ----------------------------------- |
| 1. Installation, pairing and monitoring      | 13/13                               |
| 2. Bidirectional stove controls              | 9/9                                 |
| 3. Supervised ignition, heating and shutdown | 7/7                                 |
| 4. MultiAir pairing and independent control  | 15/15                               |
| 5A. MultiAir UX and migration                | 12/12                               |
| 5B. Heating schedule Flows                   | 12/12                               |
| 5C. General Flow and Advanced Flow           | 18/18                               |
| 6. Dedicated Homey schedule editor           | Withdrawn from V1 scope             |
| 7. Custom dashboard widgets                  | Withdrawn from V1 scope             |
| 8. Upgrade, Insights and translation review  | 11 passed, 4 failed, 1 untested     |
| **Combined historical results**              | **97 passed, 4 failed, 1 untested** |

The owner reported zero functional failures on the reference installation. The Phase 8 failures were translation checks. Phases 5A–5C were performed on development commit `93eb638e54caf3c8cf436fcbe48c75686528a7d0`. These are owner-reported physical results for the reference hardware. Automated tests run separately against mocks and loopback bridges.

### Phase 8 on b7320063efea52bc6585de50711b77e164d2ed8f

| Result       | Owner-reported checks                                                                                                                                                                                                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Passed (11)  | Existing devices preserved, existing Flows preserved, room temperature history, target temperature history, heating power history, combustion temperature history, pellet consumption history, operating hours history, service countdown history, MultiAir fan history and English translation. |
| Failed (4)   | German, Italian, Spanish and Dutch translation reviews.                                                                                                                                                                                                                                          |
| Untested (1) | French translation.                                                                                                                                                                                                                                                                              |

The four failed languages were subsequently withdrawn from V1 by the owner. The historical results above describe the build tested in Phase 8. English and French are the current V1 scope. The owner later approved the wording of the French locale catalog in commit `68ed5463341f0db871288ab516116d6ecc7fa25a`. The French Phase 8 device check remains untested. French Compose labels, on-device presentation, connection recovery and sustained polling still need physical verification.

## Install and collect logs on Homey Pro

Run these commands in the project directory with Node.js 24. The pinned Homey CLI uses the current Homey selection for `install` and `run`. Use the CLI's interactive account and Homey selection when prompted. `run --remote` streams app logs while running on the selected Homey. `install` leaves the app installed for longer tests. Verify your Homey selection before running either command.

```sh
git fetch origin
git switch dev
git merge --ff-only origin/dev
npm ci
npm run validate:homey
npx --yes --package=homey@4.6.4 -- homey login
npx --yes --package=homey@4.6.4 -- homey select
npx --yes --package=homey@4.6.4 -- homey app install
```

For a supervised session with logs, use this command in place of the install command. The Homey CLI removes the development instance after stopping a run. Save the terminal output before stopping. [Homey CLI install and run](https://apps.developer.homey.app/the-basics/getting-started/homey-cli)

```sh
npx --yes --package=homey@4.6.4 -- homey app run --remote
```

## Provisional test matrix

| Component                                     | Test coverage to establish                                                                                                                                                                         |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Homey Pro running Homey 12.9.0 or later       | Start with the available Homey Pro. Verify native device tiles and capability UI on each model before claiming support. Homey Cloud is outside scope.                                              |
| Open Firenet 5.0.0 through 5.4.0              | Five exact source-reviewed versions. 5.3.0 is physically validated on the reference PARO. Test the [additional bridge and stove combinations](COMPATIBILITY.md#verify-an-installation) separately. |
| Numeric link, stove mainboard 2.25            | Core controls, numeric setback rules, frost, thermostat power and one schedule slot per day.                                                                                                       |
| Text link, stove mainboard 2.26/2.27 and 2.28 | Verify core controls. For V28, confirm extended writes after synchronization.                                                                                                                      |
| Text link 2.29 V3                             | Verify core and extended controls, two schedule slots, MultiAir on eligible installations and the DOMO BACK baking target.                                                                         |

## Checklist

1. Install the development app on Homey Pro. Record the commit and Homey firmware.
2. Add **Open Firenet stove** using a bridge IP. Repeat with a resolvable hostname on a second installation if available. Verify the app rejects unrelated HTTP responders and duplicate pairing.
3. Change the bridge address, use **Repair**, and confirm existing Flows still reference the same Homey device. Try another bridge address and verify the repair refuses it.
4. Compare reported temperatures, fuel total, runtime, maintenance countdown, counters, fan and auger speeds, flap positions, external request, hopper lid, diagnostics and versions with the bridge UI. Record missing values and distinguish bridge firmware from mainboard firmware.
5. Test target temperature and Manual, Auto and Comfort modes. Compare the bridge settings with the physical stove display.
6. Supervise any start and stop tests in accordance with the stove operating manual. Verify the fireplace area is safe before requesting a start. Check the stove display directly and avoid starting through an unattended Flow.
7. Record the time of the request, HTTP acknowledgement or refusal, bridge setting readback, and physical stove response. Include an unready case when safely available. Verify an on request and actual ignition/heating are distinguishable.
8. Create Flow and Advanced Flow examples for a state change, connection, threshold crossing and supported action. Verify no startup or duplicate heating event after reconnecting. Check the native on/off and setpoint cards.
9. Pair only installed MultiAir fan positions. Compare on/off, Auto, all five manual speeds and trim against the bridge and stove. Change a fan's zone and verify it still follows only the original bridge.
10. Use Flow or Advanced Flow to set and clear heating slots. Check activation separately, exercise supported slot capacity, adjacent and overlapping times, and verify `24:00` end readback. Record any differences between bridge readback and the physical stove display. Restore the original schedule on the stove or through the Open Firenet web interface.
11. Check English and French. Switch to another Homey language and confirm app-provided text falls back to English. Look for clipped Flow arguments, mistranslated states, missing keys and broken placeholders.
12. Verify Insights graphs for temperature, setpoint, heating percentages, fuel, operating time, maintenance and applicable fan values. Confirm disconnections produce gaps without synthetic zeros.
13. With the stove in a safe state, disconnect and reconnect the bridge's network. Check backoff, stale indication and recovery events.
14. If the hardware manual permits, simulate loss of the bridge-to-stove link while leaving the network up. Verify the bridge remains reachable and command attempts are refused.
15. Measure continuous two-second polling for a sustained period and compare one- and five-second settings. Record request latency, failure rate and recovery with and without the firmware web UI open.
16. Record ESP32 free heap, minimum free heap, link stability and web UI responsiveness before and after the polling trial.
17. Record Homey app memory and CPU before and after the trial. Check for growth after repeated repair or device removal.
18. Repeat with two bridges, where available. Disconnect one and verify the other stove, fans and Flows continue operating.
19. Restart the app and verify paired devices retain their identities and settings. Remove a fan, then a stove, and verify polling ownership and remaining fan availability match the documented lifecycle.

## Report results

For the schedule Flow follow-up, record the current week and activation state. Set and clear a single slot, then test weekdays, weekend and every day. Use Advanced Flow text tags for a start and end time, including a `24:00` end. Reject an overlapping range, confirm unrelated slots and activation after each edit, and restore the initial week. Verify the stove display separately from bridge readback.

Include the commit SHA, Homey model and firmware, Open Firenet and stove versions, model and fan count, polling interval, applicable checklist item, expected result, actual result and timestamped CLI output. For commands, note the operation, whether the bridge reported it and what the physical stove did. Redact addresses, MACs, Wi-Fi details and account data from shared logs. Capture a screenshot for device presentation, pairing or translation issues where practical.
