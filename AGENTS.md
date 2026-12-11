# Project instructions

Open Firenet for Homey is a local-first Homey Apps SDK v3 integration. Keep V1 REST-only and use the firmware implementation and OpenAPI as protocol sources. Pin upstream revisions for research and document differences with the Home Assistant reference.

## Engineering

- Apply Robert C. Martin’s Clean Code principles pragmatically. Use explicit, consistent names and small, cohesive functions and modules with clear responsibilities.
- Apply SOLID, DRY, KISS and YAGNI where they improve the code. Prefer composition and avoid speculative abstractions, premature optimization, needless dependencies and generic managers or helpers.
- Separate protocol communication, domain logic and Homey-specific code. Replace unexplained values with named constants and remove unused imports and dead code.
- Use modern JavaScript supported by the target Homey runtime and the project’s CommonJS convention. Prefer async/await. Validate data at system boundaries, handle errors explicitly, surface unexpected exceptions and minimize mutable state.
- Keep identifiers, source, technical documentation, commits and necessary comments in English. Localize user-facing strings for English, French, German, Italian, Spanish and Dutch.

## Comments

- Explain why only when a firmware quirk, protocol restriction, safety requirement or workaround needs context. Prefer better names and structure. Keep architectural explanations in `docs/`.
- Omit comments that describe obvious code, decorative separators, boilerplate, unnecessary JSDoc and commented-out code. Keep related behavior together when splitting it would make it harder to follow.

## Testing and delivery

- Use deterministic, isolated tests of observable behavior. Cover normal cases, edge cases and failures using mocks at external boundaries. Never send commands to a physical stove during automated tests or weaken a test simply to pass.
- Keep changes scoped. Run linting, formatting, tests and available Homey validation. Report failures, unexecuted checks, known limitations and unresolved issues.
- Keep the app identifier, licensing and branding provisional until approved by the maintainers.
- V1 excludes MQTT, external cloud services, firmware updates, OTA and release checks, bridge restart and factory reset, pellet stock, heating costs and additional stove management outside the reference feature set. Installed firmware display and API compatibility checks are in scope.

## Git branching and releases

- `main` contains stable, released versions only. Never commit or push directly to `main`.
- `dev` is the integration branch for ongoing development. Integrate development changes into `dev` only after approval.
- Create all feature and fix branches from `dev`. Use `feature/OFH-XXX-description` for development tasks and `fix/description` for bug fixes.
- Push only when explicitly authorized. Never rebase shared branches or force-push without explicit owner approval.
- The project owner performs the final local review and release preparation and exclusively opens release pull requests from `dev` to `main`.
- Never automatically open a release pull request or merge `dev` into `main`. The project owner squash-merges each release into `main` as a single commit.
- Create tags and GitHub releases or publish to the Homey App Store only with explicit approval.
