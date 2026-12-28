# Hulldown

Hulldown is a desktop companion for World of Tanks. It reads your replays, tracks session WN8 and WNX and shows how many battles contributed to each result. The application stores history in a local SQLite database. No game mod is required.

## Features

- **Battle tracking** — incremental scanning of your `.wotreplay` folder into a local SQLite database, including abandoned battles and multi-account setups
- **Session review** — compare damage and assist against earlier results in the same tank. Select a bar or a battle to see the individual report.
- **Local coach** — review openings, shooting, changes during a long session, maps and vehicle strengths. Check the underlying battles and follow a five-battle drill in Monitor. Full Random replays can also show key moments, damage by opponent, HP lost to unseen enemies and a practical next step. Coaching requires no AI tokens, server or credentials.
- **WN8 / WNX lab** — change an existing sample or plan the next 5, 10 or 20 battles. See how each assumption affects your target and turn a realistic damage threshold into practice.
- **Tanks** — compare two WG careers or follow local results for 7, 30 or 60 days or all time. Damage drops requires at least five reports per sample and a decline of at least 150 average damage and 20% against earlier games.
- **Trends** — follow your sessions, economy, maps and career. Select a session, map or day to view the underlying battles.
- **News & patches** — official WoT news and update feeds in-app
- **Auto-detection** — player name, account ID, and region detected straight from your replays; instant switching between multiple detected accounts

## After a session

Choose **English** or **Polski** during setup, in the player menu or in **Settings**. The language changes immediately and stays on this device. Existing profiles start in English. News and archived text retain their original language.

Enable recording of all battles in WoT. On first launch, confirm the detected replays directory and player. For a custom Steam library, select its `steamapps/common/World of Tanks/eu/replays` folder. When several accounts share a folder, select the player and region. An empty folder also allows manual setup with a known account ID. The last-battle file alone cannot build a history.

Hulldown scans at startup and after a player or folder change. Settings can disable the additional 30-second checks. A partial import lists unreadable files. Repair them and retry, or rescan all files to revisit older results. When a full report changes, Hulldown recalculates associated local counter estimates and withdraws any it can no longer reconcile.

**Last session** groups Random Battles by start time. A gap of more than 30 minutes begins another session. Choose **Today**, **3 days**, **7 days**, **30 days** or **All random** for other periods. Day filters use the local calendar. Select the included count to inspect coverage or use full reports only. **All modes** also lists older entries whose game mode is unknown. A Frontline battle with several vehicles appears once under **Multiple vehicles**. Open it for combined figures and the vehicle count. Rescanning with the original replay corrects earlier single-vehicle results.

**Session** and **Monitor** show WN8, WNX, damage, assistance and win rate. In the last session, signed changes compare the selection with and without its latest battle. They require at least two full reports and no estimates or missing results in that selection. The map and time above the scores identify the latest battle even when you inspect an older one. **Details** includes net credits, frags, spotting and rating coverage. In Monitor, **Previous battles** opens the two earlier reports when available.

**WNX** uses the [Tomato.gg formula and color scale](https://tomato.gg/wnx). Hulldown compares damage, assistance, frags and spots with the expected totals for the tanks you played. The number beside each rating tells you how many battles count. A star means Tomato.gg used substitute values for at least one tank. An approximation sign marks estimates from counters. A dash means the rating is unavailable. A map selects the battles to include and has no rating multiplier.

The chart shows up to 30 battles in chronological order. A reference line uses up to 30 earlier full reports per tank before the selected period. Outlined bars have no baseline. Use the arrow keys to inspect a battle and Enter to open its report. The log sorts across pages. **Under 2:00** filters the log to verified early destructions while the scores and chart keep their original scope. **All battles** opens the replay library.

In the battle log, **Statistics** shows the recorded figures, credits and available damage breakdown by opponent. **Coach** opens the assessment for a full single-vehicle Random Battle. Switch between them without closing the battle or losing your selected shot. Incomplete battles and estimates still open their available details.

**Left early?** Wait for the match to end. Try opening that battle’s result from a notification in the WoT garage. Wait for the next scan or choose **Retry scan**. Session totals alone cannot unlock Coach. Opening Statistics in Hulldown displays the data already imported. If Coach still shows help, check your account, region and replay folder. Keep the original file. Recovery depends on WoT providing a readable result that can be matched to that battle. The effect of individual WoT tabs still needs a [controlled test](docs/windows-recovery.md).

Open **Coach** to see **Route and shots** for a supported recording. The map uses the original recording and the local WoT installation beside the replays folder. Select a firing point, use the arrows or move the slider. The gold arrow shows the initial shot direction. Zoom in to isolate the approach and the first few seconds after firing. The coach can compare nearby firing positions with different terrain profiles.

**Incoming hits** shows direct hits that cost you HP. A red arrow appears when a recorded enemy position and projectile agree with the hit. You can compare the direction with your own recent shot and zoom in on a nearby rock when the installed map matches the recording and provides a supported collision model. The marker identifies part of the rock. It cannot establish where your tank would have been safe. See [supported replay versions and limits](docs/replay-evidence.md#movement-and-shot-locations).

Use **See why** to inspect the examples behind a training suggestion or **Review battle** to open a single example. Choose **Try 5 battles** to preview a drill. **Start drill** replaces the suggestion beside your battle log with progress. Select **Open Monitor after starting** for a compact view of your latest result. Leaving Monitor keeps the drill active. You can also open Monitor without starting a drill. In **Coach → Review**, choose the last session, seven days or thirty days. Use **Explore** to compare findings and **Why this drill?** to see how one was selected. A short sample may have only an observation. See [eligibility and thresholds](docs/insights.md) and [what the replay contains](docs/replay-evidence.md).

**Coach → WN8 / WNX lab** uses full reports with matching XVM or Tomato.gg values. Choose a rating or open **Lab** beside the score on the dashboard. The lab shows the reference date and coverage. Public stats sync can refresh the data. Use **Change past** to try adding 300 average damage. In **Next 5**, set a target and check the required damage with the other assumptions held fixed. WNX also lets you adjust average assistance. **Train for 5 battles** saves your assumptions with the drill. Passing four attempts does not guarantee the average or rating. See [lab calculations and limits](docs/wn8-lab.md).

### Following a drill

1. Check the tank, Random Battle format, scoring rule and starting point before pinning. The comparison uses up to 30 matching full reports in the last session, falling back to recent history if that tank and format were absent. This starting point stays fixed.
2. **Session** and **Monitor** show the next five matching full reports in battle order. Select a mark to inspect a battle. Surviving or lasting at least two minutes meets an opening target. A destroyed tank with no reliable timer stays unscored. Unscored full reports occupy a slot. Estimates and pending rows do not.
3. Late or corrected results can change an unfinished set. The fifth full report saves a snapshot on this device for the current player and region. Four successes pass the drill. Check the changes in damage and assistance before repeating. Five games alone cannot establish lasting improvement.
4. Open **Coach → Drill history** to revisit sets. A mark opens the latest report even if the saved score predates a correction. Repeat the goal, raise an eligible numeric threshold after passing, or choose another focus. An unfinished drill carries over between sessions. **End drill** or replacing the goal asks for confirmation if you have attempts. Ending it keeps the individual reports but drops the unfinished set. Completed drills move off the live display when another session begins. Dismissing a finished drill preserves it in history. Existing pins migrate on first use.

| Source | What contributes to the session |
|---|---|
| Full replay or matching garage report | Individual battle stats and net credits. The next scan can pick up a newly available report. |
| Tank counters | A single missing result can be reconstructed when the changes match. Open a row to see which additional counters were available for that battle. Multiple missing results can contribute together when all fall inside the selected period. |
| Local game files | Scans check the vehicle cache and `game.log` beside the replay folder. The log can show time alive even for a pending battle. Open a battle to see gross and net credits when the vehicle totals isolate one result. Session credit totals, economy reports and drills still require full reports. |
| Pending / No report | The replay has no final result. After 30 minutes the label changes to **No report**. Recovery continues on each scan. |
| Group only | Open the row to see the combined result and whether the entire group falls inside the selection. Hulldown never divides this total among individual battles. With complete Random history, saved Wargaming counters can supplement the local counters. |

Two matching checkpoints around one battle can also provide shots, hits, penetrations, damage received and blocked, and the change in tank XP. Tank XP can differ from the final award with bonuses. A matching Wargaming baseline can restore older shooting totals and damage received. The rounded blocking average is insufficient for this calculation. Counter estimates stay outside training and full-report comparisons. A later garage report or replay result takes priority.

**Alive / Battle** shows survival time and total battle time in minutes and seconds. Sorting uses survival time. A tilde (`~`) indicates an estimate. A bound such as `≤7:21` means the battle had already finished by that time. A dash marks an unavailable measurement. A replay ending early never establishes the match duration.

Leaving Hulldown running gives it more chances to capture the vehicle counters between battles. WoT can replace old counters or rotate the log. Hulldown keeps the recovered measurements in its local database, skips ambiguous matches and never imports raw log lines into the database. See [evidence and limits](docs/replay-evidence.md).

The local reader supports the tested WoT EU 2.4.2.2 random battle report format and version 117 vehicle counters on Steam/Proton and in Windows AppData. It ignores unknown layouts. WN8 uses [XVM expected values](https://static.modxvm.com/wn8-data-exp/json/wg/wn8exp.json) cached after the first successful download. Hulldown includes an offline copy of the [WNX table](https://api.tomato.gg/api/wnx/wnx-expected-values.json). Public stats sync checks for newer values after 24 hours or on manual refresh. If a download fails, the last valid table remains available.

## Installing and updating

Choose the file for your system in [Hulldown releases](https://github.com/xTurl/Hulldown-releases/releases). Close Hulldown before installing an update. The update banner opens the matching download or the release page. Installation is manual.

- **Windows x64** — run `Hulldown-Setup.exe`. Run the new installer over the previous version to keep your history.
- **Linux x64** — extract the entire `hulldown-linux-x64-<version>.zip` and open the extracted folder. Run `bash install.sh` to add Hulldown to your desktop menu, or launch `./hulldown` directly. Earlier releases may only have a Windows installer.

The Linux installer runs without root privileges. It places each build under `${XDG_DATA_HOME:-$HOME/.local/share}/hulldown-desktop` and switches the `current` link after copying the files. To update, unpack the new ZIP in a separate folder and run its installer. You can remove the previous build directory after closing the old app. To uninstall, remove the build directory tree, `applications/hulldown.desktop` and `icons/hicolor/256x256/apps/hulldown.png` under the same data directory. Your profile and replay files remain on disk.

## Requirements for building from source

- Node.js 22.22.2 or later in the 22.x line, or 24.15.0 or later in the 24.x line
- A [Wargaming application ID](https://developers.wargaming.net/applications/) (build-time, for the WG API)

## Getting started

```bash
git clone https://github.com/xTurl/Hulldown.git && cd Hulldown
cp .env.example .env      # then put your Wargaming application ID in .env
npm ci                    # install locked dependencies and SQLite binaries
npm start                 # launch in dev mode
```

## Privacy and local analysis

Use **Mark problem** in the player menu or press **Ctrl+Shift+M** in a report. **Settings → Diagnostics** lets you preview and save a UTF-8 TXT, enable detailed logging for 15 minutes, clear events or turn logging off. Events stay on this computer for up to seven days. Switching player or region clears the local diagnostic history. Review the TXT before sharing it manually. See the [diagnostic guide](docs/diagnostics.md) and [Windows test instructions](docs/windows-recovery.md) in Polish.

Replay files stay on your computer. The app contacts Wargaming for public account and vehicle data and game news, XVM and Tomato.gg for rating values and GitHub for updates.

The desktop build evaluates rules on local statistics. It never submits prompts or queries AI usage limits, even for an upgraded profile. You can read saved analyses from earlier versions. Under **Settings → Data & privacy**, you can remove an unused Claude credential, clear downloaded WG statistics for the active account or rescan all files without erasing battle history. Clearing the cache keeps historical progress, archived advice, both rating tables and local results. New career points include separate coverage for WN8 and WNX. Older career points have no WNX. Session ratings are recalculated from available results. A rescan cannot reconstruct files already removed from both the library and disk.

If the settings file cannot be parsed, Setup offers to save a private copy named `config.json.<id>.bak` before rebuilding settings. The original bytes may contain a legacy credential. Removing a key in Settings changes the active configuration only. Keep backups private.

**Upgrading from an older release** — The shared AI service has shut down. Install a release with local coaching to generate new advice. Old installations with a personal Claude key may still contact Anthropic directly. Avoid opening Coach in those versions if a key is saved. The local build lets you remove it in Settings. Archived tank advice is shown only when the player and region are known.

Read the [privacy policy](https://hulldown.app/privacy/). For privacy requests, send Krzysztof a private message on the [Hulldown Discord](https://discord.gg/jFCBdcpzgD).

### API keys

- **`WG_API_KEY`** (`.env`) — Wargaming application ID, embedded at build time by Vite. Required for player/tank statistics.

## Scripts

| Script | Purpose |
|---|---|
| `npm start` | Run the app in development mode (Vite + Electron Forge) |
| `npm run lint` | ESLint over all sources, including `.vue` files |
| `npm run typecheck` | `vue-tsc --noEmit` for TypeScript and Vue templates |
| `npm test` | Vitest unit and integration tests |
| `npm run test:coverage` | V8 coverage for `src/main` and `src/shared` |
| `npm run make` | Build the platform package (Squirrel on Windows, ZIP on Linux and macOS). Linux ZIP needs no system zip command. |
| `npm run make:linux` | Build and check the x64 ZIP, packaged IPC channels and Wargaming ID. |
| `npm run test:linux-install` | Test that ZIP in a temporary home. Requires unzip, desktop-file-utils and a supported Node version. |
| `npm run release` | Version bump + release via release-it |

## Architecture

Electron app with three isolated layers:

```
src/
├── main/               # Electron main process (Node)
│   ├── index.ts        # window bootstrap, security (sandbox, navigation guards)
│   ├── ipc/            # IPC handlers + input validators
│   ├── services/       # SQLite (db, cache), Wargaming API, replay parser, config
│   │                   # session-review, review-window, drills, wn8-lab, repositories
│   └── coach/          # insights.ts, local-coach.ts and read-only report-history.ts
├── preload/            # contextBridge — exposes a typed, whitelisted window.api
├── renderer/           # Vue 3 + Pinia + Tailwind UI (no Node access, sandboxed)
│   ├── views/          # routed pages (Dashboard, Tanks, Analytics, Coach, ...)
│   ├── components/     # shared components
│   └── stores/         # Pinia stores
└── shared/             # types and pure utilities used by both processes (WN8 math,
                         # map names, training rules)
```

- **Security** — isolated, sandboxed renderer, CSP, Electron Fuses and allowlisted external links.
- **Data** — SQLite in the user data directory, with a separate cache for downloadable WG stats and long-lived history.
- **Replays** — incremental scanning with a safety window. The app checks for updated results, garage reports and matching counters.
- **Coaching** — `scripts/local-coach-only.ts` rejects online analysis clients in all desktop entry points. Tests cover offline analysis, saved reports and upgrades from profiles with a key.

## Tests

Tests in `src/__tests__/` cover rating math, replay parsing, SQLite queries, IPC validation, local analysis, drill history and isolation from old providers. Run `TZ=Europe/Warsaw npm test` and `TZ=America/Los_Angeles npm test` on Linux. Run `node scripts/benchmark-coach.mjs` to measure session queries against 50,000 synthetic games with Electron and its native SQLite module. See [measurements](docs/insights.md#reproducing-the-measurements) and [the decision on local language models](docs/local-language-model.md).

For replay upgrades, `replay-upgrade.test.ts` seeds historical SQLite rows, imports a synthetic Frontline replay, then reopens the database without the file. It checks row identity, archived reports, region matching and rescans. `updater.test.ts` simulates GitHub responses for different platforms and network failures.

After renderer or packaging changes, run `npm run make:linux && npm run test:linux-install` on Linux x64. Rebuild first because the installer test reads the ZIP in `out/make`. It drives the packaged interface through setup, recovery from an invalid path, battle details, the library, tanks, trends, WN8 / WNX lab, monitor and settings. It then reinstalls the app and checks saved history. The test uses a temporary home and a synthetic replay. It requires no personal profile or live API results.

## CI / Releases

- `CI` workflow: lint + typecheck + tests on every push/PR to `main`
- `build-windows.yml` checks a clean install and an upgrade from the pinned 1.12.2 installer on separate hosted Windows runners. The test removes the synthetic replay from the scan path before upgrading so the app has to preserve SQLite history.
- `build-linux.yml` checks the ZIP, desktop launcher, repeat installation and history after a restart. Both build workflows also accept manual runs. Branches matching `qa/desktop-*` use a placeholder WG ID.
- `release.yml` waits for both platforms on a version tag. It publishes the tested Windows installer, Linux ZIP and SHA-256 checksums together to [Hulldown-releases](https://github.com/xTurl/Hulldown-releases/releases).

Configure the Actions secrets `WG_API_KEY` for official builds and `RELEASES_TOKEN` for publishing. Both builds inspect packaged scripts for online analysis clients.

## Author and license

Hulldown is an independent project by [Krzysztof (xTurl)](https://github.com/xTurl). The application code is available under the [MIT License](LICENSE). Third-party assets and game data retain their own licenses.

Game data provided by Wargaming. © Wargaming.net. All rights reserved. [World of Tanks](https://worldoftanks.eu/) · [Wargaming Support](https://wargaming.net/support/en/products/wot/)
