# Supervised hardware test plan

## OFH-029 and the password patch

The owner reported seven passes and zero functional failures with firmware 6.0.0 on Homey Self-Hosted Server. The checks covered updating without losing devices, preserving Flows and MultiAir, unauthenticated operation, temperature/mode/heating power, MultiAir commands, schedules through Flow, and error and hopper lid cards.

After installing the 0.3.1 Test build, enable the bridge password. Open the existing stove’s Advanced settings while it is unavailable. Check that a wrong password gives feedback, then save the correct one and confirm stove and fan recovery. Rotate it and repeat. Disable protection on the bridge, clear the setting, restart the app and verify recovery. Check device, Flow, zone and Insights preservation. Review redacted logs for firmware warnings and accidental password exposure. These authentication checks are pending owner testing after Test distribution.

The development build passes local validation and automated simulation. Record the Homey model and firmware, bridge firmware, stove brand/model and mainboard version before testing. Use a trusted LAN. The bridge accepts unauthenticated HTTP, and a matching station MAC provides identity continuity without authenticating the responder.

Start with the owner's Homey Self-Hosted Server, RIKA PARO, bridge 5.3.0, mainboard 2.28 V28 and both installed MultiAir fans. Follow the [installation guide](INSTALLATION.md). Record when core controls and extended controls become available. Exercise each fan independently and verify Auto, manual speed and trim against the stove. Check PARO split-log states, both schedule slots, frost, offset and Eco eligibility. Keep bridge firmware at 5.3.0 for the reference trial.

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

The four failed languages were subsequently withdrawn from V1 by the owner. The historical results above describe the build tested in Phase 8. English and French are the current V1 scope. The owner later approved the wording of the French locale catalog in commit `68ed5463341f0db871288ab516116d6ecc7fa25a`. The French Phase 8 device check remains untested. French Compose labels, on-device presentation, connection recovery and the brief resource sanity check remain pending.

## Install and collect logs

Use the [installation guide](INSTALLATION.md) to select the target, install persistently or run a temporary session with streamed logs. Record the commit and target Homey before the trial. Save redacted logs before ending a session.

## Provisional test matrix

| Component                                     | Test coverage to establish                                                                                                                                                                         |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Homey Pro running Homey 12.9.0 or later       | Start with the available Homey Pro. Verify native device tiles and capability UI on each model before claiming support. Homey Cloud is outside scope.                                              |
| Open Firenet 5.0.0 through 5.4.0              | Five exact source-reviewed versions. 5.3.0 is physically validated on the reference PARO. Test the [additional bridge and stove combinations](COMPATIBILITY.md#verify-an-installation) separately. |
| Numeric link, stove mainboard 2.25            | Core controls, numeric setback rules, frost, thermostat power and one schedule slot per day.                                                                                                       |
| Text link, stove mainboard 2.26/2.27 and 2.28 | Verify core controls. For V28, confirm extended writes after synchronization.                                                                                                                      |
| Text link 2.29 V3                             | Verify core and extended controls, two schedule slots, MultiAir on eligible installations and the DOMO BACK baking target.                                                                         |

## Release candidate session

Allow approximately 30–40 minutes on the reference installation. Reuse the 97 successful checks above. Repeat only the targeted regressions below. Use the existing 5.3.0 bridge and keep the stove in a safe operating state.

| Time         | Check                                                                                                                                               |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 5 minutes    | Install persistently without clearing data. Verify the existing stove, fans and Flows remain present and readings resume.                           |
| 10 minutes   | Check a reversible setpoint, one installed fan setting and one existing Flow or schedule action. Restore any changed settings and inspect readback. |
| 5–7 minutes  | Briefly interrupt and restore bridge network access while safe. Check stale indication, recovery and absence of a spurious heating transition.      |
| 5–8 minutes  | Check French Compose labels and on-device presentation for the device, a Flow and an error or unavailable state.                                    |
| 5–10 minutes | Observe normal polling and responsiveness. Note repeated errors or abnormal CPU, memory or ESP32 heap readings where available.                     |

Long-term stability can be observed during normal use. There is no mandatory 24-hour observation and no formal long-duration test is claimed. Homey Pro and additional firmware combinations remain pending for broader physical compatibility claims.

## Report results

If the targeted regression touches the weekly schedule, record the original setting and activation and restore both afterward.

Include the commit SHA, Homey model and firmware, Open Firenet and stove versions, model and fan count, polling interval, applicable checklist item, expected result, actual result and timestamped CLI output. For commands, note the operation, whether the bridge reported it and what the physical stove did. Redact addresses, MACs, Wi-Fi details and account data from shared logs. Capture a screenshot for device presentation, pairing or translation issues where practical.

## TypeScript migration smoke test

- Update an existing installation and verify stove and MultiAir devices, password settings, zones and Flows are preserved.
- On firmware 6.0.0, verify connectivity, temperature and heating power controls, one MultiAir command, an existing Flow, and schedule slot readback.
- Verify diagnostic Flow configuration with existing cards. Use naturally occurring observations where available.
- Restart the app, confirm authentication and state recover, and review logs for startup or credential errors.
