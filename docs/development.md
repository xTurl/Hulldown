# Development guide

[Documentation](README.md) · [Architecture](#architecture) · [Data flows](#data-flows) · [Migrations](#database-migrations) · [Translations](#translations) · [Tests](#tests) · [Packaging](#packaging) · [Releases](#releases)

For a ready-to-run build, see [installation instructions for Windows and Linux](../README.md#installing-and-updating).

## Getting started

Use Node.js **22.22.2 or later in the 22.x line** or **24.15.0 or later in the 24.x line**. The [project manifest](../package.json) defines the supported ranges. [`.nvmrc`](../.nvmrc) selects Node 22.

```sh
git clone https://github.com/xTurl/Hulldown.git
cd Hulldown
npm ci
```

`npm ci` installs the locked dependencies, including the SQLite binaries. The project includes the compiled replay reader. You only need Rust to [rebuild that component](../scripts/replay-reader/README.md).

For live player and vehicle statistics, use a separate development [Wargaming application ID](https://developers.wargaming.net/applications/). If `.env` does not exist, create it from [`.env.example`](../.env.example) with `install -m 600 .env.example .env` on Linux or `Copy-Item .env.example .env` in PowerShell. Set `WG_API_KEY` and keep the file out of Git. [Vite](../vite.main.config.ts) embeds the ID in the main process at build time. Anyone with the package can read it. Never put a player token, server secret or publishing credential in this field.

Optional account linking uses the same application ID. The main process requests a [WG OpenID login](https://developers.wargaming.net/reference/all/wot/auth/login/) and opens the approved regional HTTPS page in the system browser. The short-lived callback binds to IPv4 loopback on an ephemeral port with a random path. Requests for [private player data](https://developers.wargaming.net/reference/all/wot/account/info/) and logout send credentials in the HTTPS POST body with redirects disabled. The renderer receives only connection status and selected account fields. Keep tokens, redirect URLs and raw responses out of diagnostics. An explicit opt-in enables an encrypted session file with Electron safeStorage when supported. Linux plaintext and unknown backends use memory only.

See the [security model and release checklist](wargaming-security.md). Run `npm run test:wg-security` on Linux with local loopback available. The unit tests simulate WG and the system keyring. On Windows, use the [native DPAPI and live test procedures](wargaming-security.md#windows-verification). Never include a real credential in a fixture or screenshot.

For local replay and recovery tests, `WG_API_KEY=offline-qa` disables Wargaming API calls. Other services such as news, updates and rating feeds may still use the network. The local coach requires no AI key.

Run `npm start` to open the development build with Electron Forge and Vite.

## Architecture

Hulldown keeps file access, SQLite and network clients in the main process. The sandboxed Vue interface uses a typed preload bridge.

| Area | Where to start |
|---|---|
| Desktop shell | [Main entry point](../src/main/index.ts) creates the window and sets navigation guards. [Forge configuration](../forge.config.ts) controls packaging and Electron fuses. |
| IPC | [Handlers](../src/main/ipc/handlers.ts) and [Zod validators](../src/main/ipc/validators.ts) serve calls from the [preload bridge](../src/preload/index.ts). [Window types](../src/shared/types/global.d.ts) describe `window.api`. |
| Interface | Register [Vue views](../src/renderer/views/) in the [router](../src/renderer/router/index.ts). [AppHeader](../src/renderer/components/AppHeader.vue) contains the main navigation. [Pinia stores](../src/renderer/stores/) hold shared state. |
| Storage | [Repositories](../src/main/services/repos/) keep battle history and progress separate from downloaded statistics. See [profile files](player-guide.md#profile-files) and [database migrations](#database-migrations). |

The `@/` alias resolves to `src/` in the [main build](../vite.main.config.ts) and `src/renderer/` in the [renderer build](../vite.renderer.config.mts). The renderer also uses `@shared/` for `src/shared/`.

### Data flows

To trace a call, search for its channel across the preload bridge, handler and [diagnostic policy](diagnostics.md#developer-checks). For example, `rg -n 'session:review' src` connects `window.api.getSessionReview` to the main process. When adding a channel, validate inputs in the main process and update the bridge, window types and policy together.

| Channel | How the data moves |
|---|---|
| `replays:scan` | The [scanner](../src/main/services/replay-scan.ts) writes [parsed replays](../src/main/services/replay-parser.ts) to SQLite in batches. It checks incomplete rows against garage reports, local counters and available [WG snapshots](../src/main/services/abandoned-backfill.ts). Use `window.api.scanReplays(true)` to revisit files while preserving history. See [recovery limits](replay-evidence.md#recovering-a-partial-random-result). |
| `player:info`, `tanks:list` | [Public sync](../src/main/services/public-stats.ts) reads WG statistics and refreshes XVM and Tomato.gg reference tables. The account profile uses `account/info.global_rating` for PR and a separate optional `account/wtr` request for WTR. `cache:clear` clears downloaded WG statistics for the active player. |
| `tanks:details` | Optional `setup` contains crew roles and compatible standard equipment from the existing WG vehicle sync. [Local rules](../src/renderer/utils/tankSetup.ts) filter [reviewed guides](../src/renderer/data/tank-setups.ts) and rank alternatives by role or class. Check the standard device IDs in [wg-vehicles.ts](../src/main/services/wg-vehicles.ts) and the guide version together after game updates. The reviewed samples and [training plans](../src/renderer/data/crew-training.ts) are bundled data. |
| `tanks:setup-icons` | The [main process](../src/main/services/setup-icons.ts) reads equipment, perk and crew role icons from the installed game. Only missing equipment and perk images use WG through Electron's HTTP cache. The channel takes no arguments. Verify the pinned paths against [crewskills](https://developers.wargaming.net/reference/all/wot/encyclopedia/crewskills/) and [provisions](https://developers.wargaming.net/reference/all/wot/encyclopedia/provisions/) when updating the guides. Keep the images out of the bundle per the [WG API terms](https://developers.wargaming.net/documentation/rules/agreement/). |
| `battle:icons` | One vehicle key. Local PNGs for impacts, shells, mastery and a vehicle silhouette. Missing images leave all text in place. |
| `tanks:presentation` | No arguments. The [client catalogue reader](../src/main/services/tank-presentation.ts) loads nation flags, mastery badges and vehicle metadata from the game packages beside the configured replay folder. The renderer uses the catalogue only for display and discards it when the folder changes. |
| `tanks:thumbnails` | A batch of up to 50 vehicle keys. The [local reader](../src/main/services/game-icons.ts) loads 160 × 100 vehicle images from the game GUI packages. [Visible thumbnails](../src/renderer/composables/useTankThumbnails.ts) share batches across the period strip, battle log, reports, pickers and rankings. Keys come from replays or the nation and tag in the cached WG encyclopedia. |
| `tanks:field-icons` | The [shared local reader](../src/main/services/game-icons.ts) takes no IPC arguments. It reads allowlisted PNGs from `gui-part1.pkg` through `gui-part4.pkg` beside the configured replay folder. The guide uses both selected and unselected 120 × 120 variants. Missing images fall back to the other state or an outline symbol. |
| `session:review`, `coach:evidence` | [Session review](../src/main/services/session-review.ts) selects records for the requested period. The [evaluator](../src/main/coach/insights.ts) ranks observations. The UI can request the underlying battles by ID. |
| `battle:local-debrief`, `battle:map` | The [local coach](../src/main/coach/local-coach.ts) reads the saved report. The [map service](../src/main/services/battle-map.ts) starts a [worker](../src/main/services/spatial/worker.ts) that reads the original replay for the [timeline](replay-evidence.md#battle-timeline). |
| `training:current` | [useGoal](../src/renderer/composables/useGoal.ts) sends the owner and action to [drills](../src/main/services/drills.ts). The service stores the starting point and completed attempts in `training_drills`. Opening a corrected report leaves the saved score intact. |
| `coach:wn8-lab` | The [lab service](../src/main/services/wn8-lab.ts) groups full Random Battle reports by tank. The [simulator](../src/shared/utils/wn8-lab.ts) applies the [WN8 and WNX rules](wn8-lab.md) to that sample. |

Coaching reads cached vehicle and rating data. The [build guard](../scripts/local-coach-only.ts) rejects online analysis clients in desktop entry points. See [why the summaries use deterministic rules](local-language-model.md).

### Refreshing offline equipment and crew guides

The [vehicle catalogue](../src/renderer/data/field-vehicles.ts) drives both guide searches. For each vehicle ID in the EU client, check the [offline setup data](../src/renderer/data/vehicle-setups.ts) in `scripts.pkg` under `scripts/item_defs/vehicles`.

1. Preserve every vehicle's `crew` entry in order. Each key is a main qualification and its space-separated values are bonus roles. Group identical arrays of seats together.
2. Apply the standard device IDs from [wg-vehicles.ts](../src/main/services/wg-vehicles.ts) and the `vehicleFilter` entries in `common/optional_devices.xml` to the tier and tags in the nation list. Check include and exclude rules, including wheeled lights. Group IDs by their resulting equipment lists.
3. Check every turret and gun against the nation's shared gun definitions. Reserve `magazineOnly` for vehicles with conventional multi-round clips on every gun. Exclude autoreloaders, double barrels, automatic cannons and mixed configurations. Update `slowFrontline` from the forward speed limit for assault mediums, assault TDs and assault, breakthrough and versatile heavies.
4. Review the [equipment priorities and crew plans by role](../src/renderer/data/role-setups.ts). Verify all vehicles with `npm test -- tank-setup field-modifications`. Keep each observation attached to its exact combination of devices.

### Updating equipment statistics for the other 672 vehicles

Use the **Equipment (In-game)** table under [Loadout Analytics](https://tomato.gg/tanks/70209/amx-29-be-lier/EU?tab=loadouts) in the EU view. The garage and field modification tables have different samples. Record a local JSON file named `<tankId>.json` for each vehicle outside the 30 reviewed guides. Keep all displayed rows in usage order before filtering. The [importer](../scripts/import-loadout-stats.mjs) expects these fields.

- `url` is the vehicle's public EU loadouts page. `checked` is the UTC review timestamp in ISO format. `totalBattles` is the total in the table heading.
- Each entry of `rows` contains `rank`, `equip` (an array of device family IDs), `usage` (percentage points), `battles`, `damage` and `assist`. Use an empty array only after confirming the table says **No Data**. Keep the displayed total if present, otherwise use zero. Retry failed requests separately.

Run `node scripts/import-loadout-stats.mjs <review-directory>` from the repository root. Check the reported gaps and the diff in [loadout-stats.ts](../src/renderer/data/loadout-stats.ts). The importer validates ranks, usage and counts, keeps only supported compatible standard triples and preserves the original ranks and totals. No raw pages or player data go into the app. Run `npm test -- tank-setup` and verify both languages offline. Public WG sync can restrict compatibility separately from the snapshot.

### Refreshing the 30 reviewed vehicle guides

Review the guides manually after a game update. Keep the observations in the bundle so opening a guide never requires a loadout service.

1. For each vehicle ID in [tank-setups.ts](../src/renderer/data/tank-setups.ts), open **Loadout Analytics** on [Tomato.gg](https://tomato.gg/tanks) for EU. Use **In-Game** equipment, match all three device families regardless of slot order and keep experimental devices separate. Record the tank's total battle count in `sampleSize`. Copy the usage rank, battle count, average damage and average assistance from the same row into each build's `sample`. Choose complementary uses for A and B and review their explanations.
2. Compare **Garage** crew perks by qualification with [crew-training.ts](../src/renderer/data/crew-training.ts). Use the vehicle's role and [WG training rules](https://worldoftanks.eu/en/content/guide/game-mechanics-and-achievements/crew-training/) to decide the order. The percentages describe perks already trained. Check every vehicle sharing a plan when editing it.
3. Check equipment, seats and bonus qualifications against the [WG vehicle catalogue](https://developers.wargaming.net/reference/all/wot/encyclopedia/vehicles/) and perk IDs against the WG catalogue linked above. Update `guideVersion`, `guideReviewDate` and the Polish translations together. Run `npm test -- tank-setup public-sync wargaming-encyclopedia language` and inspect both languages offline.

Check the [icon inventory](../src/main/services/game-icons.ts) against `common/optional_devices.xml` and the client's `gui/maps/icons` directories after each game update. WoT PC 2.4.2 uses 21 base images for 89 equipment variants, 48 images under `tankmen/skills/80x80` and five crew roles. Check both states of all 26 pair icons, including the two unique to the unused wheeled tree.

### Refreshing field modifications

Check the [offline catalogue](../src/renderer/data/field-vehicles.ts) against the EU client's `scripts.pkg` under `scripts/item_defs/vehicles`. Use the nation lists for IDs, names and tiers, and each vehicle's `postProgressionTree` for its modification tree. The role tag alone misses the cooled guns. Exclude private, test, rental and special-mode variants.

Check the [pairs and standard bonuses](../src/renderer/data/field-modifications.ts) against `common/post_progression/{field_modifications_trees,pairs,field_modifications}.xml`. Follow the level filters and verify that each pair's second option still reverses the first option's displayed changes. Use `imgName` for each icon. Review the [vehicle advice](../src/renderer/utils/fieldModifications.ts), Polish labels and shared guide version. Run `npm test -- field-modifications field-icons tank-setup tank-metrics public-sync` and inspect the preview with and without local game files.

### Database migrations

Append a migration to `MIGRATIONS` in [db.ts](../src/main/services/db.ts). Each array position corresponds to a SQLite `PRAGMA user_version` step. Keep existing positions stable so upgrades resume at the correct step.

| Version | What to preserve when reading old profiles |
|---|---|
| 6 | One active drill per account and region. Import a legacy pin on first access and keep completed sets frozen. |
| 7–8 | Region, correction timestamps and WN8 coverage can be missing on older rows. Use `vehicle_count` to distinguish combined Frontline totals from a single vehicle's result. |
| 9–10 | `local_details` stores inferred details separately from measured results. `replay_evidence` holds evidence extracted from the recording. Keep estimates out of drill scoring. |
| 11 | The legacy `wnx` field held WN8 plus assistance. Read Tomato.gg WNX from `tomato_wnx` with `wnx_rated_battles` for coverage. Older snapshots can lack both. |
| 12 | Nullable ammunition and consumable costs preserve older balances. Attach a verified breakdown without changing the battle ID or score correction timestamp. |
| 13 | Each account and region has its own credit goals, balance checkpoint and Monitor selection. New reports and corrections update the computed balance. |
| 14 | Credit history starts disabled for each account and region. Keep WG readings separate from manual balances and credit goals. The first 30-day window begins with an explicit opt-in. |

Exercise the migrations in [session review tests](../src/__tests__/session-review.test.ts) and the [replay upgrade test](../src/__tests__/replay-upgrade.test.ts) with `npm test -- session-review replay-upgrade`.

### Translations

Use `$t` in Vue templates and [`tr`](../src/renderer/i18n/index.ts) in renderer code. The [shared translator](../src/shared/i18n/index.ts) looks up the English text in [pl.json](../src/shared/i18n/pl.json) and falls back to English. When changing a phrase, update its key and Polish translation together. Preserve numbered placeholders such as `{0}` and keep imported names and stored identifiers unchanged.

Run `npm test -- language release-notes` to check language switching and translated release notes.

### Documentation and screenshots

Update the [README](../README.md) and the affected [guides](README.md) alongside each change to features, labels, requirements, data handling or setup. Keep the README focused on what a player can do and link to the detailed steps. Check examples and links even when the layout stays the same.

Whenever the UI changes, compare it with every screenshot showing the affected view or shared controls. Refresh those images in the same change, including for patch releases. Use the current English UI with fictional data. Keep tank models and the nation flags behind the session cards. Check framing, numbers, captions and alt text. Never capture a personal profile, real replays or account balances.

The [capture script](../scripts/capture-readme.mjs) builds the renderer in memory. It uses the fictional session and Redshire scenario from a trusted checkout of `hulldown-site` next to this repository (or set `HULLDOWN_SITE`). Set `WOT_DIR` to the game directory containing `res/packages` for the map and vehicle art. The browser serves only the local renderer bundle.

For a local comparison, use Playwright Core with its matching Chromium. If needed, install them outside the project. Set `CHROME_PATH` to use an existing Chromium executable.

```sh
tools=$(mktemp -d)
npm install --prefix "$tools" playwright-core@1.62.1
"$tools/node_modules/.bin/playwright-core" install chromium
export NODE_PATH="$tools/node_modules"
export WOT_DIR="/path/to/World of Tanks"
npm run docs:screenshots -- --check
```

The comparison reports byte differences without writing files. Browser, font and game versions can affect rendering. Preview with `SCREENSHOT_DIR="$tools/preview" npm run docs:screenshots`. Inspect the results, then copy the affected PNGs into [docs/images](images/) or run `npm run docs:screenshots` to replace all three. If the fixtures are unavailable, capture the same views manually with a fictional account.

Run `npm run check:release-docs` for local links, headings, README image references and alt text. CI runs this check without game files. Review the content and screenshots locally.

## Tests

Run checks from the repository root. During development, pass one or more filename filters to Vitest. For example, `npm test -- drill-history` runs the drill history tests. The [CI workflow](../.github/workflows/ci.yml) runs the full set of checks on pushes and pull requests to `main`.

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
| `npm run make:linux` | Build the x64 Linux ZIP and package the same Electron files as an AppImage. |
| `npm run make:appimage` | Create the AppImage under `out/make/appimage/linux/x64/` from the ZIP matching `package.json` in `out/make/zip/linux/x64/`. |
| `npm run test:linux-install` | Check ZIP installation, the launcher and the AppImage. Test fresh profiles and saved history in both formats. |
| `npm run make:deb` | Build an optional Debian package with `dpkg` and `fakeroot`. The default makers skip this target. |

Both platform-specific make commands require a configured WG ID or the QA value. [Package checks](../scripts/check-windows-build.mjs) reject private files, source maps and copies of the configured ID outside the main entry. They also verify local analysis channels and the map reader, and check bundled scripts for online analysis clients.

After renderer or packaging changes on Linux x64, install `unzip`, `desktop-file-utils`, `curl` and `sha256sum` (coreutils). Rebuild before testing because the [installer test](../scripts/test-linux-install.sh) reads both artifacts from `out/make`.

```sh
npm run make:linux && npm run test:linux-install
```

The test uses a synthetic replay and a temporary profile. It covers setup, recovery from an invalid path, battle details, the library, tanks, trends, the WN8 / WNX lab, Monitor and Settings. It then reinstalls the app and checks saved history. No personal profile or live API results are needed.

### Windows in-app updates

Set up the protected `production` environment [before adding any credentials](#releases). Store `WINDOWS_UPDATE_PRIVATE_KEY` only there, alongside `RELEASES_TOKEN`. Use a base64-encoded PKCS#8 DER Ed25519 key. Keep an encrypted backup in a secret manager. The repository variable `HULLDOWN_UPDATE_PUBLIC_KEY` holds the corresponding base64 SPKI public key. These keys are independent of Authenticode and the WG application ID.

For initial setup only, supply the existing private key from a secret manager via standard input. Never regenerate it for routine releases. In Bash, with `keyfile` pointing to a protected Ed25519 PEM file, run the following commands.

```bash
(
  set -euo pipefail
  public=$(openssl pkey -in "$keyfile" -pubout -outform DER | openssl base64 -A)
  private=$(openssl pkey -in "$keyfile" -outform DER | openssl base64 -A)
  printf '%s' "$private" | gh secret set WINDOWS_UPDATE_PRIVATE_KEY --env production --repo xTurl/Hulldown
  printf '%s' "$public" | gh variable set HULLDOWN_UPDATE_PUBLIC_KEY --repo xTurl/Hulldown
)
```

The [release workflow](../.github/workflows/release.yml) passes the same public key to the Windows maker and the approved publish job. Only the signing step receives the private key. It checks the key pair and Squirrel entry, then signs the full package name, byte length and SHA-256 digest. Missing or mismatched keys block publication. A single approval covers signing and publishing `RELEASES`, `hulldown-<version>-full.nupkg`, `Hulldown-update.json` and the installers. The first release with this key requires a manual installation. A key change requires a new trusted manual installation for clients pinned to the previous key.

The [Windows update service](../src/main/services/windows-update.ts) accepts a newer stable release for installed Squirrel x64 builds only. It verifies the manifest before streaming at most 512 MiB to a private staging directory. The downloaded file is checked again on explicit install. The app creates a single local Squirrel feed entry from the verified bytes. SHA-1 is required by that local format. Ed25519 and SHA-256 authenticate the download. The [Electron updater](https://www.electronjs.org/docs/latest/api/auto-updater) applies the local package and restarts the app. Each new download removes abandoned staging directories.

Run `npm test -- windows-update updater desktop-package`. The Windows CI update scenario applies the produced feed to a pinned baseline through Squirrel and checks the shortcut, saved history, session and restart. For a live check, install the first key-bearing release on a disposable Windows account, publish the next signed version and test cancellation, retry, **Later**, **Settings** and **Restart and install**. Verify the new version, history and WG session after restart.

### Installer dependencies

When upgrading Forge or a maker, check the overrides and `allowScripts` in [package.json](../package.json).

- [Forge](../forge.config.ts) copies the target platform's SQLite prebuild to `resources/node_modules/better-sqlite3/build/Release/better_sqlite3.node`. Keep that path in sync with [db.ts](../src/main/services/db.ts) and the [Linux installer](../scripts/install-linux.sh).
- The `@electron/rebuild@4.2.1` override selects node-gyp 13 for tar 8 support. Recheck it when upgrading Forge. The npm 12 script policy uses supplied binaries for SQLite and esbuild and allows the pinned Windows maker to select its 7-Zip binaries.
- The `@electron/asar` override keeps the installers on the project's ASAR version and selects glob 15 for its archive walk. Remove the nested override once ASAR accepts a patched glob release directly. Check `npm ls glob @electron/asar` and both platform makers after changes.
- `electron-installer-common` and `electron-winstaller` use the project's ASAR version. The local [glob](../scripts/installer-glob/index.cjs) and [rimraf](../scripts/installer-rimraf/index.cjs) adapters supply the callback APIs expected by the Debian installer and Windows staging cleanup. Keep the matching devDependencies so npm resolves the local paths from the project root. Retire each adapter and override when its consumer no longer needs it.
- The [Linux ZIP writer](../scripts/linux-zip.ts) preserves Unix permissions and symlinks. [Squirrel startup](../src/main/squirrel-startup.ts) handles Windows installer events.
- The [AppImage builder](../scripts/make-appimage.sh) downloads fixed releases of appimagetool and the type 2 runtime. Update their URLs and SHA-256 digests together. CI runs AppImage with `APPIMAGE_EXTRACT_AND_RUN=1` so it works without a FUSE mount. For a desktop check, also launch the file directly on a machine with FUSE.

Run `npm test -- desktop-package` to check binary selection, archive metadata and staging cleanup. Verify both platform makers with the [build workflows](#releases).

## Releases

For the first release with WG sign-in, complete the [account linking checklist](wargaming-security.md#manual-release-checklist), including the README, privacy policy and website updates.

The [Windows](../.github/workflows/build-windows.yml) and [Linux](../.github/workflows/build-linux.yml) build workflows accept manual runs and pushes to `qa/desktop-*` branches. Branch builds use `offline-qa`. Tag builds require the release application ID.

- Windows runs WG security tests and an Electron DPAPI test before packaging. A clean install and an upgrade from the pinned 1.12.2 installer run on separate hosted runners. The upgrade removes the synthetic replay from the scan path first so that the app has to preserve SQLite history. A synthetic WG session in an isolated profile spans the installer run.
- Linux checks the ZIP, desktop launcher, repeat installation and AppImage. Both formats must restore history after a restart. The AppImage runtime sets `APPIMAGE`, which lets the update banner select the matching format.

The [publish job](../.github/workflows/release.yml) requires both platform workflows to succeed. Windows failures, including failed session tests and any Windows installation scenario, and Linux WG coverage failures block publication. The developer's live WG login is separate from CI. QA pushes run with the offline application ID.

Configure `WG_API_KEY` as a repository secret for builds. Confirm the [WG application type and limits](https://developers.wargaming.net/documentation/guide/getting-started/) and retire unused IDs in the developer portal. Replacing an ID in Git does not revoke it.

In the source repository, restrict the `production` environment to selected **tags** matching `v*` with no branch rules. Require `xTurl` as the sole reviewer, allow self-review so the owner can approve a tag they pushed, and disable administrator bypass. Store `RELEASES_TOKEN` only in this environment. Limit it to contents write access on the releases repository. Remove any repository-level copy.

After both builds pass, open **Actions**, select **Build & Release** for the intended tag and choose **Review deployments**. Inspect the commit, workflow changes and tested artifacts before approving `production`. Reject unexpected runs. Without approval the publish job cannot start.

The [credential check](../.github/workflows/secret-scan.yml) scans the current tree and its history with Gitleaks, including a WG-specific rule. Exceptions cover four exact vehicle identifiers in specific test files and the historical first-commit finding. The release waits for this check before it runs the makers. The publish job creates [GitHub attestations](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations) for the three packages and `SHA256SUMS`. Verify downloads against the [source repository and tag](../SECURITY.md#verify-a-download).

### Optional Windows Authenticode signing

For a local Windows build, install a trusted code-signing certificate with a private key in the current user's personal store and set `WINDOWS_SIGNING_THUMBPRINT` to its 40 hexadecimal digits. Forge passes the certificate selector to SignTool. Signatures and timestamps use SHA-256.

For hosted tag builds with an exportable certificate, configure the repository variable `WINDOWS_SIGNING_THUMBPRINT` and secrets `WINDOWS_SIGNING_PFX` (base64 of the password-protected PFX) and `WINDOWS_SIGNING_PASSWORD`. The workflow imports the certificate on the disposable Windows runner and removes the temporary file. Only the import step receives those two secrets. The build checks the installer signature and the install tests check the installed executable against the expected thumbprint. With all three settings absent the build remains unsigned. Partial configurations fail. Never commit signing material. Hardware-backed keys require a compatible signing provider.

### Prepare a version tag

Before every tag, including patches, [review the README, guides and screenshots](#documentation-and-screenshots) against the changes since the previous release. Refresh any outdated view and check its caption before tagging.

1. Move completed items from `## Unreleased` into a new `## vX.Y.Z` section in the [changelog](../CHANGELOG.md).
2. Add the newest entry at the top of [`RELEASE_NOTES`](../src/shared/release-notes.ts). Use `X.Y.Z` without the `v`, a short title and two to five highlights for players. Keep technical details in the changelog.
3. [Translate](#translations) the title and highlights for the [What's new dialog](../src/renderer/components/WhatsNewModal.vue). Add the previous and upcoming version pair to the [release notes test](../src/__tests__/release-notes.test.ts). Run `npm test -- release-notes whats-new-handler`.
4. Run `npm run check:release-docs -- --next patch` for an upcoming patch. Use `minor` or `major` for the corresponding version bump. The release hook checks both files again after the bump.

The maintainer runs `npm run release` on `main` to bump the version and create a tag with [release-it](../.release-it.json). On a version tag, the [release workflow](../.github/workflows/release.yml) waits for both platform checks and production approval, verifies the version and publishes the tested Windows installer, Linux AppImage, Linux ZIP, SHA-256 checksums and release notes together to [Hulldown-releases](https://github.com/xTurl/Hulldown-releases/releases).
