# Install the development build

The app has yet to be published in the Homey App Store. Install the current development build with the pinned Homey CLI. An eventual Store installation will use the approved listing after certification.

## Choose a Homey

Firmware 6.0.0 is recommended for new installations. Enter the bridge web password in pairing if protection is enabled. For an existing stove, use **Repair** with the current bridge address and the new password. Leave the password blank to remove it after disabling protection on the bridge.

- **Homey Pro** users need a Homey at the provisional minimum of 12.9.0 or later, on a trusted LAN with HTTP access to the Open Firenet bridge. Representative Homey Pro hardware testing remains pending.
- For **Homey Self-Hosted Server**, complete onboarding first. The server process or container needs HTTP access to the bridge. Follow Athom's networking instructions for your host, including host networking in the documented Linux Docker setup. Use the bridge IP initially if hostname resolution differs between the server and the workstation. The [reference installation](REFERENCE_HARDWARE.md) records owner-reported results. [Homey Self-Hosted Server](https://homey.app/en-us/homey-self-hosted-server/) · [Athom Linux setup](https://support.homey.app/hc/en-us/articles/23975096785948-How-to-install-Homey-Self-Hosted-Server-on-Linux)

## Prepare the workstation

Use Git, npm and **Node.js 24** for Homey CLI 4.6.4. Installation and development runs use the pinned CLI directly. To install the repository's development dependencies and run its code checks, use [Node.js 22](../CONTRIBUTING.md#set-up-and-validate).

```sh
git clone --branch dev https://github.com/openfirenet/open-firenet-homey.git
cd open-firenet-homey
npm run validate:homey
npx --yes --package=homey@4.6.4 -- homey login
npx --yes --package=homey@4.6.4 -- homey select
npx --yes --package=homey@4.6.4 -- homey select current
```

Authenticate with the Homey account that can manage the target installation. Check the selected Homey before installing or running the app. [Login and selection](https://apps.developer.homey.app/the-basics/getting-started/homey-cli#additional-commands)

## Install or run with logs

For a persistent development installation on the selected Homey, use the following command. The app remains installed after the command exits.

```sh
npx --yes --package=homey@4.6.4 -- homey app install
```

For a temporary session with logs streamed to the workstation, run on the selected Homey with `--remote`. This uses the target's runtime and LAN access. Save redacted logs before pressing Ctrl+C, which ends the session and removes the development instance. Use a test Homey for temporary sessions when you need to preserve an existing installation.

```sh
npx --yes --package=homey@4.6.4 -- homey app run --remote
```

For CLI-managed local Docker development where supported, omit `--remote` and make sure both Docker and the app container can reach the required local services. The remote mode avoids differences between workstation and Homey networking for hardware checks. [Homey CLI run and install](https://apps.developer.homey.app/the-basics/getting-started/homey-cli#run-a-homey-app-in-development-mode)

## Update an existing development installation

Builds using `org.openfirenet` install as a separate app from the earlier `org.openfirenet.homey` builds. Pair the stove and installed fans in the new app and recreate affected Flows as needed. Same-ID updates follow the steps below.

From a clean checkout on `dev`, fast-forward to the desired upstream build, validate, and reinstall using the same application ID and selected Homey. Use the default install options to retain existing devices and settings. The `--clean` option deletes app data and paired devices.

```sh
git switch dev
git pull --ff-only origin dev
npm run validate:homey
npx --yes --package=homey@4.6.4 -- homey select current
npx --yes --package=homey@4.6.4 -- homey app install
```

After installation, [pair or repair the stove](USER_GUIDE.md#pairing-and-settings). Use the [hardware test plan](HARDWARE_TEST_PLAN.md) for supervised regression testing.
