# Project instructions

Open Firenet for Homey is a local-first Homey Apps SDK v3 integration. Keep V1 REST-only and use the firmware implementation and OpenAPI as protocol sources. Pin upstream revisions for research and document differences with the Home Assistant reference.

## Engineering

- Write new application source and automated tests in TypeScript. Preserve strict checks and validate untrusted payloads as `unknown` at runtime. Justify any type-system exception narrowly.
- Run `npm run typecheck` before delivery. Keep generated JavaScript out of Git and keep the application free of runtime dependencies.
- Apply Robert C. Martin’s Clean Code principles pragmatically. Use explicit, consistent names and small, cohesive functions and modules with clear responsibilities.
- Apply SOLID, DRY, KISS and YAGNI where they improve the code. Prefer composition and avoid speculative abstractions, premature optimization, needless dependencies and generic managers or helpers.
- Separate protocol communication, domain logic and Homey-specific code. Replace unexplained values with named constants and remove unused imports and dead code.
- Use modern JavaScript supported by the target Homey runtime and the project’s CommonJS convention. Prefer async/await. Validate data at system boundaries, handle errors explicitly, surface unexpected exceptions and minimize mutable state.
- Keep identifiers, source, technical documentation, commits and necessary comments in English. Localize user-facing strings for English and French.

## Comments

- Explain why only when a firmware quirk, protocol restriction, safety requirement or workaround needs context. Prefer better names and structure. Keep architectural explanations in `docs/`.
- Omit comments that describe obvious code, decorative separators, boilerplate, unnecessary JSDoc and commented-out code. Keep related behavior together when splitting it would make it harder to follow.

## Testing and delivery

- Use Node.js 22.13 or later in the 22.x series for dependency installation, lint, formatting and tests. Use Node.js 24 for the pinned Homey CLI and package verification.

- Use deterministic, isolated tests of observable behavior. Cover normal cases, edge cases and failures using mocks at external boundaries. Never send commands to a physical stove during automated tests or weaken a test simply to pass.
- Keep changes scoped. Run linting, formatting, tests and available Homey validation. Report failures, unexecuted checks, known limitations and unresolved issues.
- Preserve the approved AGPL-3.0-only license and official branding. App ID ownership and the publishing account remain pending.
- V1 excludes custom dashboard widgets, MQTT, external cloud services, firmware updates, OTA and release checks, bridge restart and factory reset, pellet stock, heating costs and additional stove management outside the reference feature set. Installed firmware display and API compatibility checks are in scope.

## Git branching and releases

- `main` contains owner-approved release candidates and stable releases.
- `dev` is the primary development and integration branch.
- Perform normal development directly on `dev`.
- Do not create feature or fix branches unless explicitly requested by the project owner.
- Before starting a task, verify the working tree and synchronize `dev` with `origin/dev` using a non-destructive strategy.
- Never overwrite or discard uncommitted owner changes.
- Keep each implementation task focused.
- Create meaningful commits for completed changes.
- Run the required quality gates before committing and pushing.
- Development tasks may commit and push directly to `dev` unless the task explicitly restricts delivery.
- Never push failing or knowingly broken implementations.
- Never force-push.
- Never rebase shared branches without explicit owner approval.
- Never commit or push directly to `main`.
- Never automatically merge `dev` into `main`.
- Never automatically open a release pull request.
- The project owner exclusively performs final release review, history cleanup, rebasing and release preparation.
- The project owner exclusively opens the release pull request from `dev` to `main`.
- Releases are integrated into `main` as a single squash commit.
- The owner controls release tags, GitHub Releases and Homey channel promotion. After explicit activation, successful `main` CI may upload a Homey Draft and a published stable GitHub Release may prepare the certification handoff. See [release preparation](docs/RELEASE.md).
