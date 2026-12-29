# Hulldown — project map (for AI agents)

Quick navigation for this repository. See the [project overview](README.md) and [documentation index](docs/README.md).

## What this project is

Desktop **Electron + Vue 3** app for World of Tanks. Replays feed local SQLite history. Wargaming supplies public statistics, XVM supplies WN8 expected values and Tomato.gg supplies WNX expected values. Coaching uses deterministic rules on the device. The old shared service was removed. There is no provider SDK or token budget.

## Tech stack

| Layer | Technologies |
|-------|--------------|
| Shell | Electron 45, Electron Forge 8, Vite 8 |
| UI | Vue 3, Pinia, Vue Router, Tailwind 4 |
| Main | TypeScript, better-sqlite3, Zod (IPC validation) |
| Coach | Local rules and historical reports |
| Tests | Vitest |

## Directory structure

```
Hulldown/
├── src/
│   ├── main/                    # Electron main process (Node)
│   │   ├── index.ts             # Window, sandbox, navigation, IPC registration
│   │   ├── ipc/
│   │   │   ├── handlers.ts      # ★ All IPC channels (single file)
│   │   │   └── validators.ts    # IPC input validation (Zod)
│   │   ├── coach/
│   │   │   ├── insights.ts      # Pure evidence selection and ranking
│   │   │   ├── local-coach.ts   # Local advice, reviews and weekly report
│   │   │   └── report-history.ts # Read-only access to historical analyses
│   │   └── services/
│   │       ├── db.ts            # ★ SQLite schema, migrations, getDb()
│   │       ├── cache.ts         # API cache and archived reports
│   │       ├── config.ts        # User config (replaysDir, account, legacy key removal)
│   │       ├── replay-parser.ts # Binary .wotreplay parser
│   │       ├── replay-scan.ts   # Incremental replay folder scan
│   │       ├── abandoned-backfill.ts  # Fill abandoned battle stats from WG API
│   │       ├── wargaming.ts     # WG API client (player, stats)
│   │       ├── public-stats.ts  # Public sync, cached fallback and progress snapshots
│   │       ├── wg-data.ts       # Vehicle encyclopedia and XVM expected values for WN8
│   │       ├── wnx-data.ts      # Bundled and refreshed Tomato.gg values for WNX
│   │       ├── diagnostics.ts   # Local event journal and TXT reports
│   │       ├── diagnostic-policy.ts # IPC tracing policy and allowed fields
│   │       ├── battle-totals.ts # Shared counters and validation for WG and local gaps
│   │       ├── review-window.ts # Session boundaries and report filters
│   │       ├── session-review.ts # Aggregates, history and training examples
│   │       ├── drills.ts         # Frozen starting points and completed sets
│   │       ├── wn8-lab.ts       # Full Random report totals and WN8 / WNX references
│   │       ├── dossier.ts       # Resolve missing reports from tank counters
│   │       ├── wot-cache.ts     # Local dossier and garage report reader
│   │       ├── app-state.ts     # lastSeenVersion ("What's new" modal)
│   │       ├── battle-analytics.ts
│   │       ├── news.ts / patches.ts / updater.ts
│   │       └── repos/           # SQL layer (battles, snapshots, api-cache)
│   ├── preload/
│   │   └── index.ts             # ★ contextBridge → window.api (types in global.d.ts)
│   ├── renderer/                # UI (sandboxed, no Node)
│   │   ├── App.vue              # Setup vs app, What's new modal, update banner
│   │   ├── router/index.ts      # SPA routes
│   │   ├── stores/              # Pinia: config, player, scan, tanks, theme, toast
│   │   ├── views/               # Pages (Dashboard, Monitor, TankDetail, Coach, …)
│   │   ├── components/          # Modals, AppHeader, RecentBattles, toasts, …
│   │   └── composables/         # useGoal, useAsyncData, useBattlesInvalidation, useWgResource
│   ├── shared/                  # Code shared main ↔ renderer (imported both sides)
│   │   ├── types/index.ts       # ★ Domain types (Battle, Tank, WhatsNewInfo, …)
│   │   ├── types/global.d.ts    # window.api typing
│   │   ├── release-notes.ts     # "What's new" modal copy
│   │   └── utils/               # WN8, semver, mapNames, vehicles, wgErrors, …
│   └── __tests__/               # Vitest (flat layout, name = feature)
├── scripts/
│   └── linux-zip.ts             # Linux ZIP with Unix modes and installer
├── forge.config.ts              # Forge: Vite, Fuses, makers (ZIP linux, Squirrel win)
├── vite.main.config.ts          # Main build; define WG_API_KEY
├── vite.preload.config.ts
├── vite.renderer.config.mts     # Vue + Tailwind
├── assets/                      # App icons
├── .env / .env.example          # WG_API_KEY (build-time)
└── .nvmrc                       # Node 22.22.2+ or 24.15+ within those LTS lines
```

## Data flows (short)

```
.wotreplay folder
    → replay-scan.ts → replay-parser.ts → battles-repo → SQLite
    → abandoned-backfill.ts (WG API when stats are missing)

Public sync → public-stats.ts → wargaming.ts / wg-data.ts / wnx-data.ts → memory and SQLite

UI (Vue) ──window.api──► preload ──IPC──► handlers.ts ──► services/
Session → session:review → session-review.ts → coach/insights.ts → coach:evidence
Training → composables/useGoal.ts → training:* → drills.ts → training_drills
WN8 / WNX lab → coach:wn8-lab → services/wn8-lab.ts → shared/utils/wn8-lab.ts
Coach → coach/local-coach.ts → account-scoped SQLite queries
scripts/local-coach-only.ts blocks online analysis clients in all desktop builds.
```

## IPC — where to look

Everything in `src/main/ipc/handlers.ts`, exposed in `src/preload/index.ts`, typed in `src/shared/types/global.d.ts`.

| Prefix | Examples | Service |
|--------|----------|---------|
| `config:` | get, save | config.ts |
| `player:` | search, info, detect | wargaming, replay-scan |
| `replays:` | scan, list, map-stats, economy | replay-scan, analytics |
| `session:` | review, today | session-review, session-report |
| `tanks:` | list, details, local-tips | cache, coach/local-coach |
| `battle:` | local-debrief, saved-debrief | coach/local-coach, coach/report-history |
| `coach:` | local-report, historical-report, report-history, evidence, wn8-lab | coach/local-coach, coach/report-history, battles-repo, wn8-lab |
| `training:` | preview, current, history | drills |
| `diagnostics:` | event, control | diagnostics, diagnostic-policy |
| `cache:` | clear, clearMem, stats | cache.ts |
| `app:` | version, whats-new, mark-version-seen | app-state, release-notes |
| `shell:` | openExternal | URL validation in handlers |

New IPC channel: handler → preload → `global.d.ts` → (optional) test in `src/__tests__/`.

## On-disk user files (Linux)

| Path | Contents |
|------|----------|
| `~/.config/hulldown/config.json` | replaysDir, accountId, region, optional legacy credential |
| `~/.config/hulldown/app-state.json` | `lastSeenVersion` (What's new modal) |
| `~/.config/hulldown/cache.db` | SQLite (battles, cache, archived reports) |
| Claude API key | Legacy value preserved opaquely until removed in Settings. No new keys accepted. |

## Build and run

```bash
npm ci               # install locked dependencies, including SQLite prebuilds
npm start            # dev (Forge + Vite HMR)
npm test             # vitest
npm run package      # → out/hulldown-linux-x64/hulldown
npm run start:packaged
npm run make         # Linux ZIP via yazl
```

**Known gotchas:**

- **SQLite** — better-sqlite3 13 ships Node-API binaries. Forge copies the target binary to the path checked by the Linux installer and used in `db.ts`.
- **Native tooling** — the override for `@electron/rebuild@4.2.1` selects node-gyp 13, which supports tar 8. Recheck it when upgrading Forge. The npm 12 script policy uses the supplied SQLite and esbuild binaries and allows the pinned Windows maker to select its 7-Zip binaries. Review these entries on upgrades.
- **Installer dependencies** — `electron-installer-common` and `electron-winstaller` read metadata with the project’s ASAR version. The local `scripts/installer-*` packages adapt Node file operations to the callback APIs used by those specific versions. Keep the matching devDependencies so npm resolves the local paths from the project root. Retire each adapter and override when its consumer upgrades. Test with `desktop-package.test.ts` and both makers. Windows installer events are handled in `src/main/squirrel-startup.ts`.
- **Linux ZIP** — `scripts/linux-zip.ts` streams the archive with Unix modes and symlinks.
- **Artifacts** — `out/`, `out-test/`, `out-test-raw/`, `.vite/` are in `.gitignore`.
- **MakerDeb** — disabled by default (needs `dpkg`/`fakeroot`); use `npm run make:deb` separately.

## Where to change things (cheat sheet)

| Task | Files |
|------|-------|
| New UI page | `src/renderer/views/`, route in `router/index.ts`, link in `AppHeader.vue` |
| New IPC channel | `handlers.ts`, `preload/index.ts`, `global.d.ts` |
| DB schema / migration | `src/main/services/db.ts` |
| Evidence and comparisons | `src/main/coach/insights.ts`, `src/main/coach/local-coach.ts`, `docs/insights.md`, `docs/replay-evidence.md` |
| Five-battle drill | `src/main/services/drills.ts`, `src/shared/utils/training.ts`, `src/renderer/utils/drill.ts`, `src/renderer/composables/useGoal.ts` |
| WN8 / WNX lab | `src/shared/utils/wn8.ts`, `src/shared/utils/wnx.ts`, `src/shared/utils/wn8-lab.ts`, `src/renderer/components/Wn8Lab.vue`, [lab guide](docs/wn8-lab.md) |
| Diagnostics and recovery | `src/main/services/diagnostics.ts`, `src/main/services/diagnostic-policy.ts`, [diagnostics](docs/diagnostics.md), [Windows recovery](docs/windows-recovery.md) |
| Provider isolation | `scripts/local-coach-only.ts`, `scripts/check-windows-build.mjs` |
| What's new modal | `release-notes.ts`, `WhatsNewModal.vue`, `app-state.ts`, `handlers.ts` (app:whats-new) |
| New release version | `package.json` version, entry in `release-notes.ts`, `CHANGELOG.md` — run `npm run check:release-docs`; see `.cursor/skills/hulldown-release-notes/SKILL.md` |
| Styling / theme | Tailwind in components; `stores/theme.ts` |
| WG API | `public-stats.ts`, `wargaming.ts`, `wg-data.ts`; key in `.env` → `vite.main.config.ts` define |

## Code conventions

- **Security:** renderer runs sandboxed; no `nodeIntegration`; Claude key never reaches the renderer.
- **Multi-account:** most SQL queries filter by `account_id` from config.
- **Training** uses the configured account and region. Schema v6 keeps one active pin per owner. Schema v7 records region, corrections and rating coverage. Schema v8 separates combined Frontline vehicle totals from single-tank results. Import a legacy pin only on first access. Freeze completed sets and open corrected reports separately. Keep counters and estimates out of drill scoring.
- **Local analysis** reads cached XVM and vehicle data only. Keep network refresh in the public sync flows. Use `node scripts/benchmark-coach.mjs` for the synthetic 50k-game benchmark.
- **Cache:** `cache:clear` clears downloaded WG stats for the active player. Use `scanReplays(true)` to rescan without deleting history.
- **Tests:** colocated by feature (`*-handler.test.ts`, `local-coach.test.ts`); in-memory SQLite for integration tests.
- **Import alias:** `@/` → `src/` (main) or `src/renderer/` (renderer vite config).

## Related docs

- [Player guide](docs/player-guide.md) — setup, session review and drills
- [Development guide](docs/development.md) — build configuration, architecture, tests and packaging
- [`CHANGELOG.md`](CHANGELOG.md) — change history
