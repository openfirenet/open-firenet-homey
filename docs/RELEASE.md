# V1 release preparation

Version `0.1.0` is a development build. The [proposed V1 release notes](../CHANGELOG.md#unreleased) are for owner review. The [Store asset guide](STORE_ASSETS.md) covers the official brand, artwork, metadata and English and French copy.

## Build and inspect

Run the [contributor quality checks](../CONTRIBUTING.md#set-up-and-validate) from a clean checkout. Use Node.js 24 for the pinned Homey CLI.

```sh
npx --yes --package=homey@4.6.4 -- homey app validate --level publish
npx --yes --package=homey@4.6.4 -- homey app build
git diff --exit-code -- app.json
```

The build stages the files in `.homeybuild/`. Homey CLI packs that directory as a gzip-compressed tar archive for normal installation and publication. Review the staged inventory and compare relative paths and file hashes across clean builds. Archive timestamps can affect the compressed bytes even when every staged file is identical. [Homey CLI](https://apps.developer.homey.app/the-basics/getting-started/homey-cli)

### Package inventory

Two clean Windows builds with Node.js 24.22.1 and Homey CLI 4.6.4 contained the same **44 files** with identical contents. The CLI-produced gzip archives measured **455,234 and 455,231 bytes** (about 445 KiB).

| Paths                                 | Contents                                                                                            |
| ------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `app.js`, `app.json`, `package.json`  | Entry point, Compose-generated manifest and package metadata                                        |
| `drivers/stove/`, `drivers/multiair/` | Driver and device code, pairing and repair views, and driver images and icons                       |
| `lib/`                                | Transport and domain code                                                                           |
| `locales/`                            | English and French catalogs                                                                         |
| `assets/`                             | Official app icon and Store images, capability SVGs and artwork notice                              |
| `README.txt`, `README.fr.txt`         | Bilingual Store descriptions                                                                        |
| `node_modules/homey/`                 | Two-file SDK loader inserted by the pinned CLI. The project declares zero runtime npm dependencies. |

The package excludes tests and fixtures, engineering documentation, the GitHub README, original branding files and review sheets, repository tooling and lockfile. The lockfile still governs development installs from the checkout. The CLI excludes dotfiles, `env.json` and Compose sources from the archive. The app requires no credentials in a local configuration file. Do not keep private material in the app tree. The archive contains the official-artwork attribution; add the approved project license at the repository root once the owner confirms it.

## License and attribution

The repository has no tracked `LICENSE` file and declares no license in package or Compose metadata. MIT is the documented proposal. The owner still needs to confirm the license text, copyright holder and attribution before granting public reuse terms.

The implementation uses the firmware source and OpenAPI to determine the HTTP and stove protocol contract, and uses the Home Assistant integration as a behavioral reference. The audit found independently structured Node.js transport, validation and Homey adapters, with protocol field names and observed ranges derived from upstream evidence. It did not identify copied firmware or Home Assistant implementation files or vendored upstream runtime code. The owner should confirm contributor provenance and any additional attribution needs before release. The upstream firmware's AGPL and Home Assistant integration's MIT license are documented as upstream terms. They do not establish the Homey repository's license.

The owner confirmed authorization to reuse the official Open Firenet logo. Preserve the [shipped artwork notice](../assets/NOTICE.txt) and source pins in the [Store asset guide](STORE_ASSETS.md).

## Publication checklist

### Technical validation

- [x] Confirm official logo authorization and retain attribution.
- [x] Prepare English and French Store descriptions and app and driver assets.
- [x] Pass dependency installation, lint, format checks and tests on Node.js 22 and 24.
- [x] Pass Homey debug and publish validation, reproduce Compose and inspect the local package.
- [ ] Complete post-audit physical regression testing on the reference installation.
- [ ] Check French Compose wording and on-device presentation, connection recovery and long-duration polling and resource stability.
- [ ] Test representative Homey Pro hardware and additional firmware and mainboard combinations before making broader physical support claims.

The [hardware record](HARDWARE_TEST_PLAN.md#owner-reported-physical-results) preserves 97 owner-reported passes with zero functional failures in those checks and four failed translation reviews for languages later withdrawn. The owner approved the French locale catalog separately. French Compose and on-device review remain pending.

### Owner decisions and certification

- [ ] Confirm application ID ownership, publishing account and final developer metadata.
- [ ] Confirm the project license, copyright and attribution, and add the approved license notice.
- [ ] Approve Store copy, assets, final application version and release notes.
- [ ] Confirm a support contact and run `verified` validation only if using the Verified Developer route. The ordinary local Homey Store route uses `publish` validation.
- [ ] Owner opens the release pull request from `dev` to `main` for final review and squash integration.
- [ ] Owner submits to the Homey App Store and obtains certification before public release.

GitHub releases, tags and Store publication remain owner-controlled. [Homey Store submission and validation levels](https://apps.developer.homey.app/app-store/publishing)
