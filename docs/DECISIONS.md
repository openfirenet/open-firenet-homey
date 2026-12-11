# Decisions

## Approved scope

| Decision                                                      | Consequence                                                                                                                                                                                     |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SDK v3, modern JavaScript, Homey Pro, local-first             | Run LAN requests inside the Homey app. V1 uses REST exclusively with no MQTT or external cloud dependency.                                                                                      |
| One stove device, optional MultiAir devices, multiple bridges | Share one state coordinator per physical bridge. Maintain separate lifecycles and command ordering per bridge.                                                                                  |
| Discovery and manual fallback                                 | Support discovery where firmware allows, and IP/hostname pairing and repair. Detect stove model, mainboard version, bridge firmware and model-dependent capabilities.                           |
| Configurable polling with immediate refresh                   | Refresh after successful writes. Two seconds is a provisional default until measured.                                                                                                           |
| Homey-native user experience                                  | Use native capabilities where appropriate, comprehensive Flow cards including Advanced Flow, Insights, weekly scheduling and three native dashboard widgets. Cover en/fr/de/it/es/nl.           |
| Release boundary                                              | Exclude MQTT, firmware updates, OTA, release checks, bridge restart/reset, pellet stock, heating costs and additional stove management. Display installed firmware and check API compatibility. |

## Provisional implementation choices

| Choice                                                    | Validation or approval needed                                                                                                                                                                 |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `org.openfirenet.homey` and display name `Open Firenet`   | CLI accepts reverse-domain syntax. Confirm ownership, availability and maintainer approval. The Store forbids Homey/Athom trademarks in display names.                                        |
| MIT proposed, original generic development icon           | Approve license and copyright attribution, final branding and Store artwork. The mandatory debug `author.name` uses the project contributor label provisionally, without asserting ownership. |
| Node 22 runtime, CommonJS, Homey ≥12.9.0, Node 24 for CLI | Widget minimum is 12.3.0. Validate representative current and legacy Pro firmware. Agree on supported hardware, including Self-Hosted Server if desired.                                      |
| Factory station MAC as bridge identity                    | Test two bridges with fixed mDNS names, DHCP renewal, Wi-Fi and Ethernet. Agree on identity for missing-MAC payloads and replacement hardware.                                                |
| Bridge 5.4.0 as initial research/test baseline            | Choose the V1 minimum bridge version and legacy stove profile matrix from evidence. Gate controls on verified support and readback.                                                           |
| Native controls, schedule editor and optional fan devices | Confirm native fan UX, actual fan count and owner override. Confirm external room sensor display and permissions, schedule editing surface and midnight semantics.                            |
| One retry for explicit `503 stove_not_ready`              | Validate retry bounds and stale command handling. Verify numeric-link readback and partial/no-op schedule responses.                                                                          |
| Provisional two-second polling interval                   | Compare slower intervals under real concurrent load. Agree on polling bounds, timeout, backoff and stale thresholds after measurement.                                                        |

See [API mapping](API_MAPPING.md) for upstream revisions and discrepancies, and [architecture](ARCHITECTURE.md) for platform constraints.

## Polling defaults

The coordinator defaults to two seconds between completed reads, configurable from one to 60 seconds. Each request has the REST client's five-second default deadline. Failures double the delay with up to 25% jitter and a 60-second ceiling. A successful read resets the delay. A failed observation immediately invalidates freshness. Observations also expire after the greater of ten seconds or twice the polling interval. These values remain provisional until hardware testing.
