# V1 release preparation

Version `0.2.0` is prepared for the Homey Test channel. Firmware 6.0.0 is supported in both authentication configurations based on source review and automated tests. Owner hardware validation takes place after the build is promoted to Test. See the [release notes](../CHANGELOG.md) and [Store asset guide](STORE_ASSETS.md).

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

The CLI compiles TypeScript into CommonJS in `.homeybuild`. The package excludes TypeScript source and compiler configuration, tests and fixtures, engineering documentation, the GitHub README, original branding files and review sheets, repository tooling and lockfile. The CLI also excludes dotfiles, `env.json` and Compose sources. The archive includes `LICENSE`, `NOTICE` and the separate artwork attribution.

## License and attribution

The owner approved AGPL-3.0-only, with copyright 2026 Open Firenet contributors. The root [LICENSE](../LICENSE) is the unmodified [GNU plain-text distribution](https://www.gnu.org/licenses/agpl-3.0.txt). npm metadata uses the SPDX identifier, and the Homey manifest carries the approved developer name.

The implementation uses the firmware source and OpenAPI to determine the HTTP and stove protocol contract, and uses the Home Assistant integration as a behavioral reference. The audit found independently structured Node.js transport, validation and Homey adapters, with protocol field names and observed ranges derived from upstream evidence. It did not identify copied firmware or Home Assistant implementation files or vendored upstream runtime code. The owner should confirm contributor provenance and any additional attribution needs before release. The upstream firmware's AGPL and Home Assistant integration's MIT license are documented as upstream terms. They do not establish the Homey repository's license.

The owner confirmed authorization to reuse the official Open Firenet logo. Preserve the [shipped artwork notice](../assets/NOTICE.txt) and source pins in the [Store asset guide](STORE_ASSETS.md).

### Store distribution review

The public Homey publishing guide describes standard submission and certification, and the manifest supports a public source link. No explicit AGPL exclusion or incompatible distribution grant was identified in the public publishing documentation reviewed. The general Athom Terms of Use distinguish the App Store relationship, and any agreement presented only in the publishing account remains unreviewed. Before submission, confirm the actual grant and recipient terms and check for additional restrictions or any inability to provide source. Local publish validation checks the package schema and assets. [Homey publishing](https://apps.developer.homey.app/app-store/publishing) · [Manifest source link](https://apps.developer.homey.app/the-basics/app/manifest#source) · [Athom terms](https://legal.athom.com/?document=terms-of-use)

Keep the exact released Corresponding Source publicly available from the Store source link, including Compose, build inputs and instructions, with license and copyright notices. Confirm that applicable AGPL distribution and modified network-interaction obligations can be met, including sections 6, 10 and 13 where relevant. [GNU AGPL v3](https://www.gnu.org/licenses/agpl-3.0.html)

## Draft upload and certification

Develop on `dev`. The owner squash-merges the release candidate into `main`. With Draft uploads enabled, a push to `main` uploads the exact commit after both CI jobs succeed. The upload runs only for the current `main` tip and a version higher than its first parent's version for the same app ID, or the first build of the new app ID on `main`. The job summary records the source SHA, version and build link. Open that link in Developer Tools, select the uploaded Draft and publish it to **Test**. Use the dashboard's Test link for supervised validation.

After testing, the owner publishes a stable GitHub Release tagged `vMAJOR.MINOR.PATCH` on that same public `main` commit. The protected production job verifies tag, version, ancestry and successful CI plus Draft upload for the same SHA. Follow the build link in the upload record, verify it matches the version and build tested in Homey, then submit that build for certification in Developer Tools. After Athom approves it, use Developer Tools to publish it Live. Keep the source commit and build record linked from the GitHub Release. [Publishing](https://apps.developer.homey.app/app-store/publishing) · [Updates](https://apps.developer.homey.app/app-store/updates)

The firmware 6.0.0 [hardware checklist](COMPATIBILITY.md#firmware-600-owner-checklist) is for the owner after Test distribution. It is separate from the automated gates for preparing the Test build.

Athom's [publish Action implementation](https://github.com/athombv/github-action-homey-app-publish/tree/0642b483f1eb66fbceb0c91b73df35d45fd2f3db) calls `homey app publish` with `HOMEY_HEADLESS=1` and `HOMEY_PAT`. CI uses that interface directly with [CLI 4.6.4](https://github.com/athombv/node-homey/tree/a29585ca58fd54c5f87ea98b6b72828059e9fc48) to keep the CLI pinned and avoid the Action's separate installer. Public documentation and these tools establish Draft upload. Use Developer Tools to list builds, promote to Test, submit for certification and publish after approval. The production workflow uses only GitHub records and needs no Homey token.

### Owner activation

1. In [Homey Developer Tools](https://tools.developer.homey.app/apps), sign in as an authorized member of the Homey organization and check **Apps SDK → My Apps** for `org.openfirenet`. Confirm the app record belongs to the organization and which member can upload. If the ID is unregistered or under another owner, ask Athom to confirm the supported organization registration or transfer procedure before the first upload. Public docs do not specify these steps or which organization roles may publish with a personal token. The manifest author is display metadata.
2. Get the authorized account's Personal Access Token from [Developer Tools → Me](https://tools.developer.homey.app/me). In GitHub **Settings → Environments**, create `homey-test`, allow only the `main` branch, and add an environment secret named `HOMEY_PAT`. Keep it scoped to this environment. Rotate or revoke it from Homey if access changes.
3. Create `homey-production`. Restrict deployments to version tags matching `v*` and consider a required reviewer with self-review disabled. This handoff needs no secret. Protect release tag creation separately so only trusted maintainers can publish releases.
4. Once the owner approves activation, set `HOMEY_TEST_ENABLED=true` and `HOMEY_PRODUCTION_ENABLED=true` as **repository Actions variables** under **Settings → Secrets and variables → Actions → Variables**. Leave either variable unset to keep that workflow inactive. The owner can enable Draft upload first and enable the production handoff before publishing the stable GitHub Release.

### Versioning and recovery

- Keep `0.1.0` for the initial upload. For subsequent builds, commit the next approved SemVer in `.homeycompose/app.json`, regenerate `app.json`, synchronize `package.json` and both root versions in `package-lock.json`, and add English and French entries under that version in `.homeychangelog.json`. Use a patch for a compatible fix, a minor bump for compatible features or a major bump for breaking changes. The [Athom version Action](https://github.com/athombv/github-action-homey-app-version) updates Homey metadata. This repository commits all version changes together and creates no automatic commits or tags.
- Assign a new version to each distinct upload. A GitHub Release references the already tested source and Homey build. For a hotfix, use the same `dev` to `main` path with a higher version. To roll back in Homey, prepare the intended older behavior as a new, higher version.
- After a failed, cancelled or ambiguous upload, inspect the version and build list in Developer Tools. If a build exists, use it only when its source can be verified. If the build exists but CI cannot verify the upload, or if a new source revision is needed, use a new version for the automated path. If no build exists and the original source is still the `main` tip, open **Actions → CI → Run workflow**, select `main`, enter its exact SHA in `recovery_sha`, and affirm `confirm_version_unused`. This runs both checks before attempting the upload. Workflow reruns do not replay uploads. The shared concurrency group serializes upload and handoff jobs. GitHub may replace a pending job with a newer one, so verify the intended SHA in the resulting run.

## Publication checklist

### Technical validation

Required check names for owner configuration are **Quality (Node.js 22)** and **Homey publication package**. The jobs run in parallel on pushes and pull requests without path filters. Node.js 24 is reserved for Homey CLI tooling.

- [x] Confirm official logo authorization and retain attribution.
- [x] Prepare English and French Store descriptions and app and driver assets.
- [x] Pass dependency installation, strict type checking, lint, format checks and tests on Node.js 22.
- [x] Pass Homey debug and publish validation, reproduce Compose and inspect the local package.
- [ ] Complete the [30–40 minute supervised session](HARDWARE_TEST_PLAN.md#release-candidate-session), covering installation, targeted regression, connection recovery, French UI and a brief resource sanity check.
- [ ] Test representative Homey Pro hardware and additional firmware and mainboard combinations before making broader physical support claims.

The [hardware record](HARDWARE_TEST_PLAN.md#owner-reported-physical-results) preserves 97 owner-reported passes with zero functional failures in those checks and four failed translation reviews for languages later withdrawn. The owner approved the French locale catalog separately. French Compose and on-device review remain pending.

### Owner decisions and certification

- [x] Approve developer name, license and copyright, Store copy and assets, application version and release notes.
- [x] Select standard Homey Store submission using `publish` validation.
- [x] Confirm availability of `org.openfirenet` under the Open Firenet Homey organization with the owner.
- [ ] Verify registration and publishing account in Homey Developer Tools.
- [ ] Review the publishing-account agreement, contributor provenance and exact source availability.
- [ ] Owner opens the release pull request from `dev` to `main` for final review and squash integration.
- [ ] Owner submits to the Homey App Store and obtains certification before public release.

GitHub releases, tags and Store channel actions remain owner-controlled. [Homey Store submission and validation levels](https://apps.developer.homey.app/app-store/publishing)
