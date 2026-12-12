# Homey Store identity and assets

The **Open Firenet** listing uses the official artwork and the project website's positioning, “Local control for RIKA and ANIMO pellet stoves.” The Homey copy describes how the integration uses the bridge's local REST API and names only features available in Homey. The French wording follows the official French site and the approved app terminology. [Official project site](https://openfirenet.github.io/) · [French project site](https://openfirenet.github.io/fr/index.html) · [Pinned editorial source](https://github.com/openfirenet/openfirenet.github.io/tree/da8f6b744db11054b439d561dfcd8942afcdf9f4/src) · [Homey integration repository](https://github.com/openfirenet/open-firenet-homey)

[Visual review sheet](branding/review.png) · [English Store description](../README.txt) · [French Store description](../README.fr.txt)

## Artwork and authorization

The project owner confirms that the Open Firenet authors authorized reuse of the official logo for this integration. That authorization covers the reuse described here. It does not establish manufacturer endorsement or rights to other trademarks.

| Original file                  | Use                                                                                                                                                                                                                                                                                                               |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `assets/img/brand-logo@2x.png` | Official full-color wordmark, preserved byte for byte in [branding sources](branding/brand-logo@2x.png). The Store banner scales the 1024 × 336 image proportionally and keeps its colors, emblem, lettering and tagline. The existing generic stove illustration provides device context on the dark background. |
| `assets/img/emblem-mask.png`   | Official website alpha mask, preserved byte for byte in [branding sources](branding/emblem-mask.png). The shipped app SVG mechanically converts this contour to a transparent monochrome vector so Homey can tint it.                                                                                             |
| `assets/img/brand-icon.png`    | Official site icon, preserved byte for byte in [branding sources](branding/brand-icon.png) and shown in the review sheet for comparison.                                                                                                                                                                          |

All three originals come from website commit [`da8f6b744db11054b439d561dfcd8942afcdf9f4`](https://github.com/openfirenet/openfirenet.github.io/tree/da8f6b744db11054b439d561dfcd8942afcdf9f4/assets/img). The wordmark is byte-identical to firmware `assets/brand-logo@2x.png` at [`eb2bae98b46caa5491ffa61b323c653f1b681a17`](https://github.com/openfirenet/open-firenet/tree/eb2bae98b46caa5491ffa61b323c653f1b681a17/assets) and Home Assistant `custom_components/open_firenet/brand/logo@2x.png` at [`cd8e066907953b719dd397365fc809ab8386a1bd`](https://github.com/openfirenet/open-firenet-ha/tree/cd8e066907953b719dd397365fc809ab8386a1bd/custom_components/open_firenet/brand).

The firmware repository carries AGPL v3, and the Home Assistant repository carries MIT with copyright © 2026 openfirenet. Logo reuse here relies on the authors' permission confirmed by the owner. The shipped [artwork notice](../assets/NOTICE.txt) credits the original authors and identifies the adapted files. The Homey integration is licensed under [AGPL-3.0-only](../LICENSE). Official artwork remains covered by the separate reuse permission. [Firmware license](https://github.com/openfirenet/open-firenet/blob/eb2bae98b46caa5491ffa61b323c653f1b681a17/LICENSE) · [Home Assistant license](https://github.com/openfirenet/open-firenet-ha/blob/cd8e066907953b719dd397365fc809ab8386a1bd/LICENSE)

## Homey formats and metadata

| Surface                   | Delivered files and requirements                                                                                                                                                                                                                                           |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App icon                  | [`assets/icon.svg`](../assets/icon.svg), a transparent 960 × 960 monochrome SVG formed from the official mask. Homey icons render as monochrome artwork, so the Store banner carries the original color identity.                                                          |
| App images                | [`assets/images/`](../assets/images) includes 250 × 175 and 500 × 350 PNGs and the optional 1000 × 700 PNG. The wordmark and stove are visible in each export.                                                                                                             |
| Driver artwork            | [Stove](../drivers/stove/assets) and [MultiAir](../drivers/multiair/assets) retain their transparent 960 × 960 icons and separate white-background PNGs at 75 × 75, 500 × 500 and 1000 × 1000.                                                                             |
| Capability and Flow icons | The five glyphs for mode, combustion, heating setting, heat output and fan regulation remain unchanged. Native controls and existing Flow card presentation are preserved.                                                                                                 |
| Copy and links            | English and French descriptions retain plain-text paragraphs without literal URLs. The manifest links the official website as `homepage`, the Homey integration as `source` and its issue tracker as `bugs.url`. The repository provides the detailed compatibility guide. |
| Theme and identity        | Uses the official wordmark background color `#0B121B`. The application ID, version, author, SDK v3 local platform, category and Homey minimum are unchanged.                                                                                                               |

[Homey icon, image and copy rules](https://apps.developer.homey.app/app-store/guidelines) · [Manifest links and theme color](https://apps.developer.homey.app/the-basics/app/manifest) · [Driver artwork](https://apps.developer.homey.app/the-basics/devices) · [Internationalization](https://apps.developer.homey.app/the-basics/app/internationalization)

## Export and review

The app icon uses the official mask's inverted alpha channel, traced with Potrace 2.1.8 at threshold 127, no speckle filtering, corner threshold 0 and curve tolerance 0.1. The conversion keeps the 256 × 256 source view box and sets the SVG size to 960 × 960. The checked-in vector is the only app icon used by Homey. The former house-and-flame mark and promotional illustration were removed.

Regenerate the three Store banner sizes, driver PNGs and review sheet with Sharp 0.33.5 from a separate tooling installation, such as the pinned Homey CLI's dependency tree. The original PNGs, driver SVG masters, review sheet and renderer are excluded from the installed app.

```sh
node docs/branding/render.js /path/to/tooling/node_modules/sharp
```

Homey CLI 4.6.4 passed local `debug` and `publish` validation. Review the rendered banner and small icon in the target Homey clients during the next on-device session. Store certification and the publishing account, app ID ownership and Store submission still require confirmation. The owner selected standard submission. [Homey publication and validation](https://apps.developer.homey.app/app-store/publishing)
