# V1 release preparation

Version `0.1.0` is an unpublished release candidate. The owner approved the [release notes](../CHANGELOG.md#010-unpublished), official branding, Store assets and English and French Store copy. See the [Store asset guide](STORE_ASSETS.md).

## Build and inspect

Run the [contributor quality checks](../CONTRIBUTING.md#set-up-and-validate) from a clean checkout. Use Node.js 24 for the pinned Homey CLI.

```sh
npm run validate:homey:publish
npm run verify:homey:package
git diff --exit-code -- app.json
```

The build stages the files in `.homeybuild/`. Homey CLI packs that directory as a gzip-compressed tar archive for normal installation and publication. Review the staged inventory and compare relative paths and file hashes across clean builds. Archive timestamps can affect the compressed bytes even when every staged file is identical. [Homey CLI](https://apps.developer.homey.app/the-basics/getting-started/homey-cli)

### Package inventory

Two clean builds with Node.js 24.22.1 and Homey CLI 4.6.4 produced the same 46 files with identical contents. The compressed archives measured 468,282 and 468,285 bytes.

| Paths                                 | Contents                                                                                            |
| ------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `app.js`, `app.json`, `package.json`  | Entry point, Compose-generated manifest and package metadata                                        |
| `drivers/stove/`, `drivers/multiair/` | Driver and device code, pairing and repair views, and driver images and icons                       |
| `lib/`                                | Transport and domain code                                                                           |
| `locales/`                            | English and French catalogs                                                                         |
| `assets/`                             | Official app icon and Store images, capability SVGs and artwork notice                              |
| `README.txt`, `README.fr.txt`         | Bilingual Store descriptions                                                                        |
| `node_modules/homey/`                 | Two-file SDK loader inserted by the pinned CLI. The project declares zero runtime npm dependencies. |

The package excludes tests and fixtures, engineering documentation, the GitHub README, original branding files and review sheets, repository tooling and lockfile. The CLI also excludes dotfiles, `env.json` and Compose sources. The archive includes `LICENSE`, `NOTICE` and the separate artwork attribution.

## License and attribution

The owner approved AGPL-3.0-only, with copyright 2026 Open Firenet contributors. The root [LICENSE](../LICENSE) is the unmodified [GNU plain-text distribution](https://www.gnu.org/licenses/agpl-3.0.txt). npm metadata uses the SPDX identifier, and the Homey manifest carries the approved developer name.

The implementation uses the firmware source and OpenAPI to determine the HTTP and stove protocol contract, and uses the Home Assistant integration as a behavioral reference. The audit found independently structured Node.js transport, validation and Homey adapters, with protocol field names and observed ranges derived from upstream evidence. It did not identify copied firmware or Home Assistant implementation files or vendored upstream runtime code. The owner should confirm contributor provenance and any additional attribution needs before release. The upstream firmware's AGPL and Home Assistant integration's MIT license are documented as upstream terms. They do not establish the Homey repository's license.

The owner confirmed authorization to reuse the official Open Firenet logo. Preserve the [shipped artwork notice](../assets/NOTICE.txt) and source pins in the [Store asset guide](STORE_ASSETS.md).

### Store distribution review

The public Homey publishing guide describes standard submission and certification, and the manifest supports a public source link. No explicit AGPL exclusion or incompatible distribution grant was identified in the public publishing documentation reviewed. The general Athom Terms of Use distinguish the App Store relationship, and any agreement presented only in the publishing account remains unreviewed. Before submission, confirm the actual grant and recipient terms and check for additional restrictions or any inability to provide source. Local publish validation checks the package schema and assets. [Homey publishing](https://apps.developer.homey.app/app-store/publishing) · [Manifest source link](https://apps.developer.homey.app/the-basics/app/manifest#source) · [Athom terms](https://legal.athom.com/?document=terms-of-use)

Keep the exact released Corresponding Source publicly available from the Store source link, including Compose, build inputs and instructions, with license and copyright notices. Confirm that applicable AGPL distribution and modified network-interaction obligations can be met, including sections 6, 10 and 13 where relevant. [GNU AGPL v3](https://www.gnu.org/licenses/agpl-3.0.html)

## Publication checklist

### Technical validation

Required check names for owner configuration are **Quality (Node.js 22)** and **Homey publication package**. The jobs run in parallel on pushes and pull requests without path filters. Node.js 24 is reserved for Homey CLI tooling.

- [x] Confirm official logo authorization and retain attribution.
- [x] Prepare English and French Store descriptions and app and driver assets.
- [x] Pass dependency installation, lint, format checks and tests on Node.js 22.
- [x] Pass Homey debug and publish validation, reproduce Compose and inspect the local package.
- [ ] Complete the [30–40 minute supervised session](HARDWARE_TEST_PLAN.md#release-candidate-session), covering installation, targeted regression, connection recovery, French UI and a brief resource sanity check.
- [ ] Test representative Homey Pro hardware and additional firmware and mainboard combinations before making broader physical support claims.

The [hardware record](HARDWARE_TEST_PLAN.md#owner-reported-physical-results) preserves 97 owner-reported passes with zero functional failures in those checks and four failed translation reviews for languages later withdrawn. The owner approved the French locale catalog separately. French Compose and on-device review remain pending.

### Owner decisions and certification

- [x] Approve developer name, license and copyright, Store copy and assets, application version and release notes.
- [x] Select standard Homey Store submission using `publish` validation.
- [ ] Confirm application ID ownership and publishing account.
- [ ] Review the publishing-account agreement, contributor provenance and exact source availability.
- [ ] Owner opens the release pull request from `dev` to `main` for final review and squash integration.
- [ ] Owner submits to the Homey App Store and obtains certification before public release.

GitHub releases, tags and Store publication remain owner-controlled. [Homey Store submission and validation levels](https://apps.developer.homey.app/app-store/publishing)
