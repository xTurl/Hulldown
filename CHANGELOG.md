# Changelog

## v1.18.0

### Review a session and choose your next tank

- Select a tank card to filter the session. Select it again to see all tanks. The cards and filters stay in place when you switch between a single battle and several results. The log remembers your period, vehicle, full-report filter and sort order for each account and region.
- Use **What should I play?** to find tanks for earning credits, WN8, practice, consistency or gun marks. Suggestions use at least five full Random Battle reports per tank from the last 30 days. Gun marks show recorded counts, without estimating progress towards the next mark.
- Compare two sessions in **Trends** and check how many results contributed to each rating. **Session** and **Monitor** show a short review of the latest full report and a suggestion for the next battle. Monitor also has a compact view.
- Check for changes in early destructions, penetration, damage and HP trades within the same session, vehicle and mode. Light tank comparisons include assistance alongside damage.

### Check the evidence behind coaching advice

- Expand **Why this advice?** to see recorded facts, observations and suggestions to try. Flag questionable advice, save favourite battles and add notes with a replay time and map sector. The **Battle notebook** stays in your local profile, separate for each account and region.
- In **Trends**, open **Maps** and choose **Positions**. Compare opening routes, first HP losses, loss of support and confirmed damaging shots across up to 30 recent reports on a map. Filter by battle mode, spawn side, vehicle class and result.
- Replay analysis checks terrain and obstacles for possible crossfire. Loss-of-support markers use the position where support changed. Press **J** or **K** in a report to follow the battle log in the selected order.

### Vehicles, ratings and updates

- Vehicle selectors and battle reports use models, nation flags, tiers and mastery badges from your local game files when available. The session shows account WTR and Personal Rating separately from filtered results.
- WN8 and WNX scores no longer show an approximation sign. Hover over a score to see whether it includes estimates from tank counters. Battle counts still show rating coverage, and an asterisk marks WNX fallback values.
- Session XP, net credits and gun marks come from full reports.
- Supported Windows installations can download and verify signed update packages in Hulldown. Choose **Restart and install** when ready. Manual downloads remain available on Windows and Linux.

## v1.17.2

### Safer links and verifiable downloads

- Restrict update downloads and news links to their official sources. Keep unexpected Wargaming response text out of the interface.
- Check packages for private files and misplaced application IDs. Add release attestations, optional Windows signing and redacted credential scans.
- Update packaging dependencies and remove machine-specific Cargo cache paths from the replay reader.

## v1.17.1

### Replay imports and scan warnings

- Hulldown skips replays it recognises as unsupported modes, including Steel Hunter and seasonal events. They no longer trigger unreadable file warnings or add pending results. Random Battles still count towards your stats, and Frontline stays in the library. Your saved history is unchanged.
- Select **X** to hide a scan warning. The same warning stays hidden during automatic scans. You can still check the status in the header or scan manually to see the details again.
- The window title now shows the installed Hulldown version.

## v1.17.0

### Plan your next purchase

- **Economy** ranks tanks by net credits per hour. The default minimum is five full reports per vehicle. Open **Outside the ranking** for smaller samples. Compare total spending and average cost per battle, with separate ammunition and consumable costs where the reports provide them.
- Set a credit goal, estimate the battles and play time you need and pin your progress to **Monitor**. You can enter a balance manually. Battle earnings and expenses come from local reports.
- With a linked Wargaming account, **Discover** opens the wallet, purchase planner and Monitor. Where available, compare total and average net earnings for your garage over 30 days, filter **Tanks** to owned vehicles and see when active personal reserves expire.

### Optional Wargaming connection

- Sign in through your browser from **Settings**. Hulldown checks your account ID and reads credits, gold, bonds, Free XP, Premium status and expiry, garage and personal reserves. WG offers broader access than Hulldown uses. Review the permissions before continuing.
- By default the connection lasts until you quit or the session expires. You can opt to remember it for up to seven days on a device with secure storage. Disconnect in Settings.
- Separately, you can enable local balance history to compare changes in your WG credits with earnings from full reports. **Economy**, **Balance**, **Stop and erase history** removes the readings. [Privacy and storage](https://hulldown.app/privacy/#wg)

### Session, Tanks and Coach

- Switch to Polish to see Polish map names in past battles, charts and new coaching tips. The battle log keeps its headings visible and supports keyboard navigation between pages.
- Damage drops now use unrounded averages and exclude conflicting vehicle IDs. Coach preserves the selected week and drill history page when you return from Monitor. Starting a drill during a scan no longer asks you to confirm the same change twice.

## v1.16.0

### A new look for Hulldown

- The new orange tank icon opens a redesigned session overview. Check WN8, WNX, damage, assistance and win rate together, then use the chart to find the battles that shaped your results.
- Switch between damage and assistance. The white mark compares each result with up to 30 previous battles in that tank when history is available. Hover over a bar for a preview or select it to open the report. You can also use the arrow keys and press Enter.
- The battle log, Monitor, Coach and Trends share the new layout. In Trends, switch metrics to compare sessions or review daily earnings.

### Battle reports and replay maps

- Open **Statistics → Recorded events** to review your shots alongside incoming hits and HP losses. Filter by outcome and check shell types, ricochets and hits for zero damage where the recording provides enough detail.
- Select an event to jump to that moment on the timeline when playback is available. You can inspect recorded events even when the map cannot open.
- **Legend and layers** lets you control what appears on the map. Last known enemy positions include a timer. Minimap sightings can fill gaps beyond draw range and are marked separately from detailed positions.

### Equipment, crew and field modifications

- Look up 702 Tier VI–X vehicles offline, including tanks you have never played. The catalogue combines 30 individually reviewed guides with role suggestions for 672 more vehicles.
- Compare equipment and crew training plans. Where available, the equipment comparison includes battle counts and averages from the 30 December 2026 snapshot of Tomato.gg EU data.
- Open **Field modifications** to preview the bonuses and penalties of each choice alongside the standard bonuses. Your selections are a preview and do not change your tank in World of Tanks.

## v1.15.0

### Equipment and crew

- Open **Tanks → Equipment and crew** to browse 30 vehicle guides, even offline or before your first battle in a tank. Compare two standard equipment setups and see when to switch between them.
- Each setup shows its popularity, battle count, average damage and average assistance from a dated review of Tomato.gg EU data. Maps and player skill also affect these figures. The review ships with Hulldown and stays the same until a future update.
- Follow a six-perk training plan for each crew member. Highlighted rows show the three perks trained in parallel for an additional role. Hulldown suggests the order based on vehicle mechanics and the perks players use.
- Other tanks can show class suggestions based on compatible equipment and crew roles from your last Wargaming sync. The first time you open a guide online, Hulldown loads the icons from Wargaming. Offline, the names and training plans remain available with fallback symbols.

### Battle reports and maps

- Each battle opens on its own page. Switch between **Statistics** and **Coach** without losing your selected shot. Press Esc to return to the list.
- Scroll to zoom up to 8× and drag to move the map in **Route and shots** and **Battle timeline**. Use the magnifying glass on the full timeline map to follow a tank at 2× zoom. Compatible maps show more ground detail as you zoom in.
- Jump from a shot or incoming hit to the timeline. Vehicle markers move smoothly between nearby readings and disappear across gaps in the recording.
- Left a battle early? Keep the replay and open the final result in the WoT garage. If the full result matches the recording, Coach can recover your route and shots up to the end of your drive after the next scan.

## v1.14.2

### Battle timeline

- Colored rings show the fraction of HP left on your tank, allies and visible enemies as you play or rewind a battle. Select a vehicle to see its current and maximum HP under the map.
- A missing ring means the replay could not confirm the vehicle’s HP. Use **Legend → HP rings** to hide all rings without changing the gun pointers.
- Your platoon mates appear in amber on the map and in the allied list. Follow one to see its trail in the same color. Platoon mates still count toward nearby support.

### Settings

- Open **Settings → About → Data sources and credits** for links to Wargaming, XVM and Tomato.gg and a short explanation of what each provides. Hulldown calculates WN8 and WNX on your computer.

## v1.14.1

### Battle timeline

- Select a tank on the map or in the side-by-side team lists to follow up to 20 seconds of its recorded movement. Choose **Entire replay** to find a tank that is out of sight and jump between its recorded appearances.
- Vehicle class icons and a new **Legend** make the map easier to read. Hide either team or turn off **Gun directions** to reduce clutter.
- Small pointers show the approximate direction of each gun. They disappear when readings stop. A gun pointing your way does not prove that the player was targeting you.
- **Flanks** now uses team starting positions to choose between west, center and east or north, center and south. Use **Change split** to switch manually.
- A note explains why Coach picked the opening moment, even when it falls near the end of the battle. Choose **Go to start** to return to the first recorded position.

### Player menu

- Compare the battle counts used for WN8 and WNX with the total on your WG account. If tank statistics are ahead of the account total, the menu explains when to sync again.

## v1.14.0

### Battle timeline

- Open **Battle timeline** from a supported Random Battle report. Play at 1×, 2× or 4×, drag the slider or jump to first contact, a shot, a hit or a change of position. The original route and shot map remains in the Coach report.
- Select a green square or red diamond to identify a tank and its sector. The map shows positions recorded by your game client. Markers disappear when updates stop.
- Replay the five seconds before a key moment. When Coach finds a comparable shot, jump back to that position and return to see how the two exchanges differed.

### Flanks and support

- **Flanks** compares your team with recorded enemies in the west, center and east. Select an area to highlight it. Coach can flag when your side became outnumbered for several seconds.
- **Support over time** shows how many allies were within 150 m. Follow the timestamps to see when you pulled away from teammates, they moved back or a nearby tank was destroyed.
- When Coach suggests regrouping, a dashed gold arrow can point toward an ally and highlight their sector. Check cover and terrain before choosing a route. A nearby tank may have no clear shot.

The timeline needs the original replay and map files from your local World of Tanks installation. Hulldown analyzes them on your computer.

## v1.13.1

**Fixes**

- **Player and tank sync** continues when Wargaming omits a vehicle name. Hulldown shows the tank ID when needed. A partial garage response leaves the last complete list and progress chart intact.
- **WN8 and WNX** keep the previous rating tables if an incomplete XVM or Tomato.gg update would drop vehicles. News skips unreadable articles, and the updater links to the release page if it cannot find a suitable download.
- **Battle recovery** keeps a readable replay start when the result is missing. A matching garage report can complete the original entry. Missing tank counters no longer count as zero when estimating results.
- **Battle reviews** keep a verified route when shot data is incomplete. Shortcuts to incoming hits and the first shot disappear when the map already shows the requested view.
- **Training history** skips damaged sets and keeps the original scores of completed drills. Starting a drill from an older page brings the new set into view.
- **Diagnostics** show which data source or field caused a failed sync and flag unreadable local records. The report omits player names, file paths and raw responses.

## v1.13.0

Hulldown now reviews battles on your PC, in English or Polish. You can set a five-battle goal, follow it in Monitor and compare your results in the WN8 and WNX lab.

### Local Coach and battle reviews

- **Coach runs locally.** The shared AI service has shut down. You can read archived reports, remove a previously saved Claude key in Settings and review new battles without an AI account.
- **Session** shows the contribution of the latest battle, rating coverage and a suggested drill. Use the arrow keys to inspect the chart or filter the log to early destructions without changing the session summary.
- Open **Statistics** for the figures or **Coach** for a review of a single-vehicle Random Battle. Supported recordings show your route, firing positions, incoming hits, damage by opponent and key moments.
- Coach links advice about openings, shooting, maps and strengths in a loss to the relevant battles. Choose your last session, seven days or thirty days.

### Training and ratings

- Follow five battles in **Monitor**, inspect earlier results and start a drill there. Completed sets keep their original scores and comparisons by account and region. History lets you review corrections or repeat a goal. Ending or replacing a drill with attempts asks for confirmation.
- The **WN8 and WNX lab** lets you change past results or plan the next 5, 10 or 20 battles. Check coverage and try a damage target in training. WNX uses Tomato.gg values and marks fallback ratings.
- **Tanks** keeps your chosen period across details, maps and battle history. Damage drops flags declines against previous reports. Compare WG careers uses lifetime results for both vehicles.

### Language, diagnostics and Linux

- Switch between English and Polish during setup or from the player menu. News and archived reports keep their original language.
- Press `Ctrl+Shift+M` to mark a problem. Preview and save a local diagnostic report in Settings. You choose whether to share it.
- Run the Linux x64 build directly from its extracted folder or add it to the desktop menu. News now includes regional events and game updates.

### Battle recovery and fixes

- **Left the battle early?** Hulldown can fill in the original entry from a matching garage report or a completed replay. Coach and drills require a full result for a single vehicle in a Random Battle. Estimates from tank counters only contribute to statistics.
- Conflicting vehicles, arena IDs, maps and ambiguous garage matches are rejected. A malformed file no longer blocks nearby replays. Scanning again preserves history, recalculates estimates and withdraws inconsistent ones.
- **All modes** combines the vehicles in each Frontline battle. Rescanning with the original replay corrects earlier single-vehicle results. Older battles with an unknown mode remain available in the library.
- Select a verified player in a shared replay folder. Setup can back up damaged settings and recover existing history. Hulldown checks a replacement folder before saving it.
- Career assistance rounds the combined average once. Sync WG data can retry XVM immediately. Career ratings and new chart points include coverage. Clearing downloaded stats preserves advice and progress and discards late responses.
- Session keeps chart markers visible on wide samples. Trends supports keyboard navigation, includes other costs in the credit summary and uses a fixed win-rate scale for maps.
- The updater selects the Windows x64 installer or the matching Linux ZIP for the new version. If the file is missing, it offers the release page. Windows packaging checks use native paths and Linux ZIP creation no longer requires a system zip executable.

## v1.12.2

**Fixes**

- Windows postinstall no longer fails when rebuilding native modules in CI
- TypeScript build fixed for packaged module path setup (`Module.globalPaths`)

## v1.12.1

**Fixes**

- Abandoned battles get damage, result, XP, and WN8/WNX stats from the Wargaming API when the replay has no result block
- Backfill finds the correct pre-battle WG snapshot even after repeated scans
- Packaged builds load `better-sqlite3` from extraResource; native deps rebuilt before packaging

## v1.12.0

**Features**

- AI features (battle debrief, weekly coach, tank tips) now work out of the box for every user via a free built-in AI proxy — a Cloudflare Worker in front of Groq, rate-limited per anonymous device and globally (see `worker/README.md`). Adding a Claude API key in Settings is now optional and bypasses the proxy for unlimited, higher-quality analysis.
- Free-tier daily limits raised (50/day for debrief and tank tips, 20/day for weekly coach) now that the user base is small; the UI shows a "X free left today" counter next to each AI feature, backed by a new read-only `GET /v1/usage` Worker endpoint that doesn't consume quota
- "What's new" modal after upgrades — curated release notes on first launch of a new version; first-time setup skips it; returning users with a replays folder configured land straight in the app (no setup wizard)

**Security**

- Claude API key is now write-only: the renderer only learns whether a key is stored (`hasClaudeApiKey`), the raw key never leaves the main process
- Renderer runs with `sandbox: true`; new windows are denied and in-place navigation away from the app is blocked
- Replay parser validates declared block sizes before allocating buffers and logs parse failures with the file name
- Battle debrief payload strings (tank/map names from replays) are sanitized before being sent to Claude

**Fixes**

- `tanks:recommendations` no longer throws when called without `force` while cached recommendations exist
- Tank Detail reloads when navigating between tank pages (`/tanks/1 → /tanks/2`); sidebar highlights the Tanks item on nested routes
- `backfillMissingWnx` and battle debrief cache are now scoped per account (`battle_debriefs` migrated to a composite `(account_id, arena_id)` primary key)
- Unified win-rate color thresholds across views (single source in `shared/utils/wn8.ts`)
- Corrupted JSON rows in the SQLite cache are treated as cache misses instead of crashing IPC handlers
- Recent Battles and Analytics show visible error states with retry instead of hanging spinners

**Tooling**

- New CI workflow (lint + typecheck + tests on push/PR)
- `.vue` files are linted (`eslint-plugin-vue`); Vitest coverage via `npm run test:coverage`
- Removed dead files and parameters (duplicate Vite config, unused store/CSS, unused `quick`/`playerName` parameters)

**Architecture**

- `handlers.ts` slimmed down to validation + delegation: WG data caching/WN8 enrichment moved to `services/wg-data.ts`, replay scan orchestration to `services/replay-scan.ts`
- `cache.ts` split into repositories (`repos/battles-repo`, `repos/snapshots-repo`, `repos/api-cache-repo`) and read-only `battle-analytics.ts`; `cache.ts` remains as a facade
- Database migrations are now numbered and tracked with `PRAGMA user_version`
- Wargaming API calls retry transient failures (network errors, 5xx, 429) with exponential backoff; the vehicle encyclopedia is fetched only for owned tank IDs
- Vehicle tag parsing deduplicated into `shared/utils/vehicles.ts`; renderer-facing types live in `shared/types`
- AI system prompts moved to `shared/ai/prompts.ts` so the Electron app and the Cloudflare Worker proxy share one source of truth; JSON response parsing extracted to `services/ai-json.ts`; new `services/ai-gateway.ts` dispatches each AI call to Claude (own key) or the free proxy (`services/free-ai.ts` + `services/device-id.ts`)

**UI/UX**

- Central battle-data invalidation: Dashboard, Analytics and Recent Battles reload automatically after scans, battle resets and player switches
- Player switching no longer reloads the whole window
- Auto-scan runs only while the Dashboard is the active view; only data-heavy views are kept alive
- Toast notifications replace `alert()` dialogs
- Battle debrief modal is accessible (dialog role, focus trap, Escape to close); sidebar navigation exposes `aria-current`
- Routes are lazy-loaded and unknown paths show a 404 page
- Shared tank display constants (class icons, nation flags, mastery badges) and a common async-list composable for News/Patches

## v1.11.1

- fix(ai): enforce authoritative performance labels and prevent contradictory advice
- refactor(ai): group AI features in `src/main/ai/`, keep `claude.ts` as pure infrastructure

## v1.11.0

**New Features**

- **AI weekly coach** — actionable 7-day performance analysis (focus/rest tanks, map playbook, common mistakes)
- **AI post-battle debrief** — on-demand tactical analysis of a single battle with a generic Claude helper

**Technical**

- Extracted `db.ts` (connection + schema + migrations) and `analytics.ts` from `cache.ts`
- Extracted `withAICache` helper; prompts moved out of handlers

## v1.10.7

- fix: correct WN8/WNX calculation for versioned tanks (`_v<N>` suffix) and improve scan buffer

## v1.10.6

- feat: persistent scan state and WG data caching for faster startup

## v1.10.5

- fix: partial battle resolution and auto-refresh setting persistence

## v1.10.4

- feat: quick-scan replay mode and replay library performance improvements

## v1.10.3

- perf: optimize database queries and async replay scanning

## v1.10.2

- fix(replay-parser): calculate netCredits with ammo and consumable costs

## v1.10.1

- fix: handle WoT temp replay files on Windows

## v1.10.0

- Remove manual battle stats entry; automatic cleanup of partial replays

## v1.9.1

- feat: show application version in Settings

## v1.9.0

- feat(dashboard): metric selector and session refresh integration
- feat(analytics): improved Maps tab timeframe labeling and empty states
- fix(services): correct timezone handling for session date comparisons
- fix(ipc): deduplicate in-flight WG API requests
- build: app icon for packaged builds

## v1.8.3

- fix: correct `Promise.all()` destructuring in `player:info` IPC handler
- ci: fix changelog generation in release workflow

## v1.8.2

- ci: release workflow fixes

## v1.8.1

**New Features**

- **Automatic Account ID Lookup** — When switching to players whose replay files use the old format (missing playerID field), Hulldown now automatically looks up their account ID from the Wargaming API using their player name. Includes intelligent region fallback (tries detected region first, then EU, NA, RU, ASIA) to find the right account.

**Improvements**

- **Extended Replay File Scanning** — Removed 200-file limit on replay scanning. Hulldown now scans all replay files in your folder, ensuring all unique players with replays are detected—including older replay files. No more missed players from large collections.
- **Smarter Player Switching** — Player switching logic now handles edge cases like null account IDs and provides detailed error messages when API lookups fail. Console logging added for easier debugging.
- **Player Cache Invalidation** — Player data is now cleared from cache when switching players, ensuring fresh stats are fetched from the WG API instead of showing stale data from the previous player.

**Technical**

- Added `clearPlayerInfoCache()` function in cache service
- Updated `config:save` handler to clear player info cache
- Enhanced `detectAllPlayersFromReplays()` to scan unlimited replay files
- Improved `switchPlayer()` in Sidebar.vue with WG API fallback and error handling

**Files Modified**

- `src/main/services/replay-parser.ts` — Unlimited replay scanning
- `src/main/services/cache.ts` — Added clearPlayerInfoCache()
- `src/main/ipc/handlers.ts` — Call clearPlayerInfoCache() on config save
- `src/renderer/components/Sidebar.vue` — Smart player switching with API lookup

---

## v1.8.0

**New Features**

- **Multi-player switcher** — If Hulldown detects multiple players in your replays folder, your name in the sidebar now shows a dropdown. Switch between players instantly — no manual reconfiguration needed.
- **Updates / Patches view** — New "Updates" page in the sidebar. Shows recent WoT patch notes, hotfixes, and micropatches pulled from the official feed, with filter tabs so you can find what you need fast.
- **Manual stats entry for incomplete battles** — Abandoned or bugged replays no longer have to sit as blank entries. Hit the pencil button on any incomplete battle to enter damage, frags, assist, and result manually — WN8/WNX recalculates immediately.

**Improvements**

- **Theme-aware error messages** — Error banners in the dashboard now correctly follow your light/dark theme instead of being stuck in dark mode styling.

**Fixes**

- **Replay filtering by player** — Hulldown now skips replays that belong to other players who shared the same folder. Only your battles are imported. Fully backwards-compatible with older replays.

---

## v1.7.0

- Dashboard two-column layout
- WNX promoted to primary stat row in SessionCard
- Net credits in SessionCard (replay-based sessions)
- Recent battles wrap responsively on narrow windows

## v1.6.0

- Tank type icons (WoT-style PNG) and nation flag emojis in Tanks tab, Recent Battles, and Tank Detail
- Tank Detail Maps tab auto-loads on switch
- Analytics: tooltip clarifying abandoned battles are excluded

## v1.5.1

- Fix: incomplete replay handling edge cases

## v1.5.0

- Track abandoned battles, filter from all analytics queries

## v1.4.4

- Analytics Maps tab period filter + Avg spotted column

## v1.4.3

- Fix: rebuild better-sqlite3 against Electron headers

## v1.4.2

- Fix: folder picker in Setup + force rebuild of better-sqlite3

## v1.4.1

- Fix: updater pointing to correct Hulldown-releases repo

## v1.4.0

- Auto-updater (checks GitHub releases)
- Multi-player detection from replays folder
- Economy chart in Analytics (ECharts)
- Net credits column in Recent Battles
