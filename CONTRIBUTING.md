# Contributing

Open Firenet for Homey uses the bridge's local REST API. Read [AGENTS.md](AGENTS.md) for engineering and delivery rules, and the [architecture](docs/ARCHITECTURE.md) and [compatibility matrix](docs/COMPATIBILITY.md) before changing protocol behavior.

## Set up and validate

Use Node.js 22.13 or later in the 22.x series for application development and code checks. Homey 12.9.0 and later runs apps on Node.js 22. The ESLint packages set the 22.13 minimum for development. [Homey app runtime](https://apps.developer.homey.app/the-basics/app#nodejs)

```sh
npm ci
npm run typecheck
npm run lint
npm run format:check
npm test
```

Switch to Node.js 24 for the pinned Homey CLI 4.6.4 and package verification. The [installation guide](docs/INSTALLATION.md) covers optional testing on your own Homey.

```sh
npm run validate:homey
npm run validate:homey:publish
npm run verify:homey:package
git diff --check
```

Use `npm run format` to apply repository formatting. Automated tests use Node's test runner with fixtures, mocks and loopback HTTP. Keep tests isolated from hardware and cover observable behavior on supported profiles.

| Path                                         | Responsibility                                                              |
| -------------------------------------------- | --------------------------------------------------------------------------- |
| `app.ts`, `drivers/`                         | Homey lifecycle, pairing, devices, capabilities and Flow handlers           |
| `lib/`                                       | REST transport, normalization, compatibility, polling and command execution |
| `.homeycompose/`, `drivers/*/*.compose.json` | App, driver, capability and Flow declarations                               |
| `locales/`, `README.txt`, `README.fr.txt`    | App and Store translations                                                  |
| `test/`, `docs/`                             | Automated tests, sanitized fixtures and project documentation               |

Edit Compose sources, then run `npm run validate:homey` to regenerate `app.json`. Include the synchronized generated manifest when it changes. The pinned Homey CLI compiles TypeScript to CommonJS in `.homeybuild`. The native Node test suite runs against CommonJS in `.testbuild`. Both directories are generated. CI uses Node.js 22 for dependency installation, strict type checking, lint, formatting and tests, and Node.js 24 for Homey CLI validation and packaging.

## Submit changes

Maintainers work directly on `dev` under the project's Git rules. External contributors should fork the repository, make focused changes in their fork, and open a pull request targeting upstream `dev`. Include the motivation, test results, compatibility evidence and any checks that require hardware. The owner handles the release pull request from `dev` to `main`.

Use intention-revealing names, cohesive functions and straightforward control flow. Keep protocol and domain behavior separate from Homey code. Comments should explain why a non-obvious constraint or decision is necessary. Use English for source, technical documentation and necessary comments. Preserve identifiers used by existing devices and Flows.

Contributions are made under [AGPL-3.0-only](LICENSE). Identify any third-party material and its terms in your pull request so maintainers can verify provenance and attribution.

## Translations and hardware evidence

English is canonical. French is the second V1 language. Maintainers may accept additional languages after coverage and native-speaker review. Translate relevant locale catalogs, Compose labels and Store text. Preserve identifiers, placeholders and units, and run the localization tests and Homey validation. Follow the terminology in the app and the stove manufacturer's documentation.

For compatibility changes, pin the firmware revision and cite the implementing handler or protocol code. Identify simulated behavior separately from hardware observations. Use the [fixture guidance](docs/COMPATIBILITY.md#verify-an-installation) when sharing sanitized state or schedule samples. Keep firmware and mainboard versions, model IDs, field types and units. Remove credentials, SSIDs, real hostnames, IP and MAC addresses, device names, personal data and secrets from public issue reports and logs.

The Homey pairing and repair address views retain small inline browser scripts because Homey loads those HTML files directly. The ESLint and Prettier configuration files use CommonJS. The CI packaging and release metadata scripts use TypeScript with Node?s native type stripping and stay outside the application package.
