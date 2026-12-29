# Development guide

[Documentation](README.md) · [Architecture](#architecture) · [Tests](#tests) · [Packaging](#packaging) · [Releases](#releases)

For a ready-to-run build, see [installation instructions for Windows and Linux](../README.md#installing-and-updating).

## Getting started

Use Node.js **22.22.2 or later in the 22.x line** or **24.15.0 or later in the 24.x line**. The [project manifest](../package.json) defines the supported ranges. [`.nvmrc`](../.nvmrc) selects Node 22.

```sh
git clone https://github.com/xTurl/Hulldown.git
cd Hulldown
npm ci
```

`npm ci` installs the locked dependencies, including the SQLite binaries. The project includes the compiled replay reader. You only need Rust to [rebuild that component](../scripts/replay-reader/README.md).

For live player and vehicle statistics, copy [`.env.example`](../.env.example) to `.env` and set `WG_API_KEY` to a [Wargaming application ID](https://developers.wargaming.net/applications/). Use `cp .env.example .env` in a shell or `Copy-Item .env.example .env` in PowerShell. Keep the file out of Git. [Vite](../vite.main.config.ts) embeds the ID in the main process at build time.

For local replay and recovery tests, `WG_API_KEY=offline-qa` disables Wargaming API calls. Other services such as news, updates and rating feeds may still use the network. The local coach requires no AI key.

Run `npm start` to open the development build with Electron Forge and Vite.

## Architecture

Hulldown keeps file access, SQLite and network clients in the main process. The sandboxed Vue interface uses a typed preload bridge.

| Area | Where to start |
|---|---|
| Desktop shell | [Main entry point](../src/main/index.ts) creates the window and sets navigation guards. [Forge configuration](../forge.config.ts) controls packaging and Electron fuses. |
| IPC | [Handlers](../src/main/ipc/handlers.ts) and [Zod validators](../src/main/ipc/validators.ts) serve calls from the [preload bridge](../src/preload/index.ts). [Window types](../src/shared/types/global.d.ts) describe `window.api`. |
| Interface | [Vue views](../src/renderer/views/), [routes](../src/renderer/router/index.ts) and [Pinia stores](../src/renderer/stores/) run without Node access. Tailwind provides styling. |
| Storage | [Database and migrations](../src/main/services/db.ts) manage SQLite in the user data directory. [Repositories](../src/main/services/repos/) keep battle history and progress separate from downloaded statistics. |
| Replay import | The [incremental scanner](../src/main/services/replay-scan.ts) calls the [replay parser](../src/main/services/replay-parser.ts) and checks for late results. [Replay evidence](replay-evidence.md) covers garage reports, vehicle counters and the on-demand map reader. |
| Session and training | [Session review](../src/main/services/session-review.ts) selects local records. The [evaluator](../src/main/coach/insights.ts) ranks evidence for the [coach](../src/main/coach/local-coach.ts). [Drills](../src/main/services/drills.ts) store starting points and completed sets. |
| Ratings | [Public sync](../src/main/services/public-stats.ts) refreshes player data and reference tables. Shared [WN8](../src/shared/utils/wn8.ts) and [WNX](../src/shared/utils/wnx.ts) calculations also power the [lab](wn8-lab.md). |

When adding an IPC channel, update the handler, preload, window types and [diagnostic policy](diagnostics.md#developer-checks) together. The [local coaching build guard](../scripts/local-coach-only.ts) rejects online analysis clients in desktop entry points. See [why the summaries use deterministic rules](local-language-model.md).

## Tests

Run these checks from the repository root. The [CI workflow](../.github/workflows/ci.yml) runs them on pushes and pull requests to `main`.

```sh
npm run lint
npm run typecheck
npm run check:release-docs
npm test
```

ESLint checks the sources, including Vue components. `vue-tsc` checks TypeScript and Vue templates. [Vitest tests](../src/__tests__/) cover replay parsing, ratings, SQLite queries, IPC validation, offline coaching, drill history and upgrades. Use `npm run test:watch` during development or `npm run test:coverage` for V8 coverage of `src/main` and `src/shared`.

On Linux, run the suite in two time zones to check calendar and session boundaries.

```sh
TZ=Europe/Warsaw npm test
TZ=America/Los_Angeles npm test
```

| Change | Additional checks |
|---|---|
| Replay imports and upgrades | [Recovery tests](windows-recovery.md#technical-verification) and [synthetic evidence checks](replay-evidence.md#reproduce-the-checks). The [upgrade test](../src/__tests__/replay-upgrade.test.ts) imports a synthetic Frontline replay, then reopens historical rows without the original file to verify row identity, archived reports, region matching and rescans. |
| Diagnostics | [Event and bridge tests](diagnostics.md#developer-checks) cover redaction, storage failures and screen context. |
| Coaching performance | Run `node scripts/benchmark-coach.mjs` against 50,000 synthetic games with Electron and its SQLite module. See the [benchmark scope and measurements](insights.md#reproducing-the-measurements). |
| Updates | [Updater tests](../src/__tests__/updater.test.ts) simulate GitHub responses on different platforms and network failures. |

## Packaging

| Command | Result |
|---|---|
| `npm run package` | Package the app under `out/` for the current platform. Use `npm run start:packaged` to run the Linux x64 build. |
| `npm run make` | Run the platform maker. Forge uses Squirrel for Windows, a [streaming ZIP writer](../scripts/linux-zip.ts) for Linux and a ZIP maker for macOS. Published builds target Windows and Linux x64. |
| `npm run make:windows` | Build and check the x64 Windows installer. |
| `npm run make:linux` | Build and check the x64 Linux ZIP without a system ZIP command. |
| `npm run test:linux-install` | Install the latest local ZIP in a temporary home, exercise the interface, reinstall and verify saved history. |

Both platform-specific make commands require a configured WG ID or the QA value. [Package checks](../scripts/check-windows-build.mjs) verify the embedded ID, local analysis channels and map reader, and check bundled scripts for online analysis clients.

After renderer or packaging changes on Linux x64, install `unzip` and `desktop-file-utils`. Rebuild before testing because the [installer test](../scripts/test-linux-install.sh) reads the ZIP from `out/make`.

```sh
npm run make:linux && npm run test:linux-install
```

The test uses a synthetic replay and a temporary profile. It covers setup, recovery from an invalid path, battle details, the library, tanks, trends, the WN8 / WNX lab, Monitor and Settings. It then reinstalls the app and checks saved history. No personal profile or live API results are needed.

## Releases

The [Windows](../.github/workflows/build-windows.yml) and [Linux](../.github/workflows/build-linux.yml) build workflows accept manual runs and pushes to `qa/desktop-*` branches. Those QA branches use the `offline-qa` application ID.

- Windows runs a clean install and an upgrade from the pinned 1.12.2 installer on separate hosted runners. The upgrade removes the synthetic replay from the scan path first so that the app has to preserve SQLite history.
- Linux checks the ZIP, desktop launcher, repeat installation and history after a restart.

For an official release, configure the GitHub Actions secrets `WG_API_KEY` for builds and `RELEASES_TOKEN` for publishing. Prepare the [changelog](../CHANGELOG.md) and [in-app release notes](../src/shared/release-notes.ts) for the target version. For example, `npm run check:release-docs -- --next patch` validates an upcoming patch. Use `minor` or `major` for the corresponding version bump.

The maintainer runs `npm run release` on `main` to bump the version and create a tag with [release-it](../.release-it.json). On a version tag, the [release workflow](../.github/workflows/release.yml) waits for both platform checks, verifies the version and publishes the tested Windows installer, Linux ZIP, SHA-256 checksums and release notes together to [Hulldown-releases](https://github.com/xTurl/Hulldown-releases/releases).
