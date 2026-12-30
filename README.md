[![Open Firenet](docs/branding/brand-logo@2x.png)](https://openfirenet.github.io/)

# Open Firenet for Homey

Bring [Open Firenet](https://openfirenet.github.io/) into Homey Pro or Homey Self-Hosted Server. The integration connects to an existing Open Firenet bridge over local REST to monitor and control compatible RIKA and ANIMO pellet stoves.

## Features

- Native Homey stove devices and optional MultiAir fan devices, with independent support for multiple bridges.
- Stove settings, operating state, temperature and diagnostic readings, with history in Homey Insights.
- Flow and Advanced Flow actions for stove and fan settings and for editing the stove's weekly heating slots.
- Flow alerts for stove errors, warnings, pellet hopper lid changes and the stove's out-of-pellets fault.
- English and French, with English as the fallback.

## Requirements

- An existing Open Firenet bridge that can communicate with the stove.
- Homey Pro or Homey Self-Hosted Server with Homey 12.9.0 or later, the provisional minimum.
- HTTP access from Homey to the bridge over a trusted local network.

## Installation

The app is currently available as a development build through Homey CLI. Follow the [installation guide](docs/INSTALLATION.md) for Homey Pro or Self-Hosted Server, persistent installation, updates and a temporary session with logs.

## Pairing

Add **Open Firenet stove** in Homey and enter the bridge IP address or a hostname that Homey can resolve. To add fans, choose **MultiAir fan** and select the installed positions for that stove. Repeat for each bridge. See [pairing, settings and repair](docs/USER_GUIDE.md#pairing-and-settings).

## Usage

Use the stove device for requested power, operating mode, heating power and target temperature. Check the reported stove state and combustion separately. Use **Set heating slot** and **Clear heating slot** in Flow or Advanced Flow to edit weekly heating times. Schedule activation is a separate action. The [user guide](docs/USER_GUIDE.md#flow-and-advanced-flow-examples) includes examples and MultiAir controls.

## Compatibility

Bridge firmware **6.0.0** is recommended for new installations and supports the optional bridge web password. Reviewed profiles cover **5.0.0 through 5.4.0 and 6.0.0**. Newer stable releases use the 6.0.0 profile with a warning, subject to mainboard and feature support. The physically validated 5.3.0 PARO installation can stay on its current firmware. See the [compatibility matrix](docs/COMPATIBILITY.md) for read-only behavior, profile restrictions and evidence.

## Troubleshooting

Check connectivity from Homey to the bridge first. If the bridge's address changed, use **Repair** on the existing device to preserve its identity and Flows. See [troubleshooting](docs/USER_GUIDE.md#troubleshooting) for access restrictions, unavailable readings and command feedback. Keep the bridge's local HTTP off the public Internet.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the TypeScript development workflow, tests, translations and sanitized hardware fixtures. Report issues through the [GitHub issue tracker](https://github.com/openfirenet/open-firenet-homey/issues).

## License and attribution

Copyright 2026 Open Firenet contributors. The project is licensed under the [GNU Affero General Public License version 3 only](LICENSE) (`AGPL-3.0-only`). The Open Firenet authors authorized reuse of the official artwork, as confirmed by the project owner. The [artwork notice](assets/NOTICE.txt) and [Store asset guide](docs/STORE_ASSETS.md) record the source and adaptation.
