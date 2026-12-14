# Contributing

Open Firenet for Homey uses the bridge's local REST API. Read [AGENTS.md](AGENTS.md) for engineering and delivery rules, and the [architecture](docs/ARCHITECTURE.md) and [compatibility matrix](docs/COMPATIBILITY.md) before changing protocol behavior.

## Set up and validate

Use Node.js 22.13 or later in the 22.x series or Node.js 24 for tests and code checks. Use Node.js 24 for the pinned Homey CLI 4.6.4. The [installation guide](docs/INSTALLATION.md) covers optional testing on your own Homey.

```sh
npm ci
npm run lint
npm run format:check
npm test
npm run validate:homey
npm run validate:homey:publish
npm run verify:homey:package
git diff --check
```

Use `npm run format` to apply repository formatting. Automated tests use Node's test runner with fixtures, mocks and loopback HTTP. Keep tests isolated from hardware and cover observable behavior on supported profiles.

| Path                                         | Responsibility                                                              |
| -------------------------------------------- | --------------------------------------------------------------------------- |
| `app.js`, `drivers/`                         | Homey lifecycle, pairing, devices, capabilities and Flow handlers           |
| `lib/`                                       | REST transport, normalization, compatibility, polling and command execution |
| `.homeycompose/`, `drivers/*/*.compose.json` | App, driver, capability and Flow declarations                               |
| `locales/`, `README.txt`, `README.fr.txt`    | App and Store translations                                                  |
| `test/`, `docs/`                             | Automated tests, sanitized fixtures and project documentation               |

Edit Compose sources, then run `npm run validate:homey` to regenerate `app.json`. Include the synchronized generated manifest when it changes. CI runs dependency installation, lint, formatting and tests under Node.js 22 and 24, then uses Node.js 24 for debug and publish validation, Compose synchronization and two local builds with package inventory and content comparison. CI does not publish or install the app.

## Submit changes

Maintainers work directly on `dev` under the project's Git rules. External contributors should fork the repository, make focused changes in their fork, and open a pull request targeting upstream `dev`. Include the motivation, test results, compatibility evidence and any checks that require hardware. The owner handles the release pull request from `dev` to `main`.

Use intention-revealing names, cohesive functions and straightforward control flow. Keep protocol and domain behavior separate from Homey code. Comments should explain why a non-obvious constraint or decision is necessary. Use English for source, technical documentation and necessary comments. Preserve identifiers used by existing devices and Flows.

Contributions are made under [AGPL-3.0-only](LICENSE). Identify any third-party material and its terms in your pull request so maintainers can verify provenance and attribution.

## Translations and hardware evidence

English is canonical. French is the second V1 language. Maintainers may accept additional languages after coverage and native-speaker review. Translate relevant locale catalogs, Compose labels and Store text. Preserve identifiers, placeholders and units, and run the localization tests and Homey validation. Follow the terminology in the app and the stove manufacturer's documentation.

For compatibility changes, pin the firmware revision and cite the implementing handler or protocol code. Identify simulated behavior separately from hardware observations. Use the [fixture guidance](docs/COMPATIBILITY.md#verify-an-installation) when sharing sanitized state or schedule samples. Keep firmware and mainboard versions, model IDs, field types and units. Remove credentials, SSIDs, real hostnames, IP and MAC addresses, device names, personal data and secrets from public issue reports and logs.
