# Diagnostics

[Documentation](README.md) · [Windows recovery test](windows-recovery.md) · [Startup problems](windows-recovery.md#if-hulldown-will-not-open)

Use a problem marker to find out what Hulldown read, what it saved and what appeared on screen. The log stays on your computer. You choose whether to share a report.

## Save a report

1. On the affected screen, choose **Mark problem** in the player menu. In an open report, press **Ctrl+Shift+M**. Note the time, what you expected and what you saw.
2. Open **Settings → Diagnostics → Preview TXT**. Choose **Save diagnostic report** to save a UTF-8 text file. You can export while a task is running. If the app froze, reopen it and try to export the report.
3. Review the file before sharing it. Include a short description and your time zone. For a visual issue, you can include a cropped screenshot after checking it for personal details. Keep your profile, replays, game files and system logs private.

If the report lacks detail, keep the first TXT. Under **Detailed logging**, select the relevant area or **All areas**. For startup issues, check **Also record the first 15 minutes after the next launch**. Then choose **Enable detailed logs for 15 minutes**, reproduce the problem, mark it and save a second report.

Detailed logging adds cache timings, successful matches, migration steps and decisions about older missing results. To capture a baseline for vehicle counters, start logging **before** the battle.

## Read the timeline

The TXT header and notes use English regardless of the interface language. Search for the event codes below when comparing reports from different builds.

1. **Identify the build.** Check the app version, build ID, platform, write status and time range. Two builds can share a version. After an update, check the `launch` entry for the run you are investigating. Event timestamps use UTC. Battle fields `day` and `time` use local time.
2. **Find `>>> PROBLEM`.** The marker's `lastOp` identifies the last operation, excluding account detection when the player menu opens. In `R2/O7`, `R2` is the run and `O7` is the operation. `O0` means there is no associated call. Follow the same run and operation numbers. `sourceOp` links requests that share a scan.
3. **Follow one battle.** Labels such as `B01` and `B02` last for one run. A battle keeps its label when a full report replaces a provisional result. Compare the saved source with what the player saw.
4. **Check the screen.** Look for `session-view` or `monitor-view` with the same data `version` as the scan update. The player may have been on another screen if neither appears.

### From replay to screen

| Event | What it tells you |
|---|---|
| `saved-setup` | Hulldown recorded a battle start. |
| `saved-wg`, `saved-dossier` | The result is an estimate from Wargaming (WG) or local vehicle counters. |
| `saved-garage`, `saved-replay`, `saved-temp` | A garage report, replay or temporary replay supplied a full result. |
| `scan-complete` | The scan finished. `pending` counts missing results across the account's history. |
| `scan-unchanged`, `scan-applied` | The interface kept the previous data or received an update. Check the subsequent view event. |

**Coach shows help instead of a review.** Check the marker's `modal` value. The battle page logs its route as `/battle/:id` and uses this field for its active tab. `stats` identifies details or statistics, `coach` identifies the review and `map` identifies the timeline. `coach-help` identifies help and `training` identifies a drill. A `dialog ok` event can mean that help opened. Look for `report-view ok` with `modal=coach` and `match=true` to confirm that the review for the selected battle arrived. Check `map-view` separately if the route is missing.

### Player and tank synchronization

If the player menu shows an error, choose **Mark problem** while the message is visible. The marker records `syncError=player:info` or `syncError=tanks:list`. When the matching failure is still in the log, follow `sourceOp` in the same run. A later automatic scan may have changed `lastOp`.

The **Last IPC error** line shows the latest failed call and its recorded cause. For example, `failure-type-error read=null property=name` means the app tried to read a name from a null value. Only recognized property names appear. When available, `mainLine` and `mainColumn` refer to the compiled main process for that build. The report omits raw exception messages, stack traces and paths.

For partial responses, `missing` counts null entries, `invalid` counts unusable entries and `total` counts all entries in the batch.

| Event | What it tells you |
|---|---|
| `wg-vehicles-partial` | Some vehicle descriptions were unavailable. Hulldown keeps the statistics and displays the tank ID when the name is missing. |
| `wg-search-partial` | The search skipped entries without a usable account ID or nickname. |
| `wg-tanks-partial` | Ratings cover the usable vehicles. This reading does not replace the saved garage or add a point to the progress chart. Sync again for a complete reading. |
| `wg-tanks-invalid` | The account's list was missing, contained a foreign account or had no usable entries. An actual empty list is valid. |
| `wg-profile-invalid` | Check the account and region if `missing=true`. When available, `property` names the first invalid field. The log omits its value. |
| `wg-wtr-invalid` | WG did not return a valid WTR for the configured player. Other public statistics can still load. |

### Rating tables, news and updates

The **Latest readings** line shows the latest result for each source, including validation after HTTP 200.

| Event | What it tells you |
|---|---|
| `tomato-partial`, `xvm-partial` | The WNX or WN8 table contained empty or unusable rows. The counts exclude any response text. `cached=true` identifies a local read. |
| `tomato-table`, `xvm-table` | The app saved the validated entries. A partial response can replace a table only if the existing vehicles remain covered. |
| `tomato-fallback`, `xvm-fallback` | The refresh failed or the app rejected the table. The previous revision keeps its original date. WNX also has a bundled copy. |
| `news-partial`, `news-invalid` | The app skipped unusable articles or rejected the feed. A failed refresh keeps the previous articles on screen. |
| `update-download`, `update-verified` | Windows download cancelled, failed or verified. Check the release manifest, signature and package if retries fail. |
| `update-install`, `update-installed` | Local package verification or Squirrel installation failed, or the update completed before restart. Confirm the new version on the next launch. |
| `update-assets-partial`, `update-assets-invalid` | GitHub supplied incomplete build information. If no suitable download remains, the banner links to the release page. |

### Missing garage results

| Event | What to check |
|---|---|
| `garage-missing`, `garage-empty` | The directory is missing or contains no result files. |
| `garage-denied`, `garage-busy` | Access was denied or a file was locked. |
| `garage-incomplete`, `garage-format` | A write was incomplete or the layout is unsupported. |
| `garage-owner`, `garage-unmatched` | The result belongs to another player or could not be matched. Check `replay`, `reports` and the `empty` or `skip` outcome. |
| `garage-ambiguous`, `garage-mismatch` | Several matches were possible or the result conflicted with the recorded vehicle or arena. |

The log shows when the scanner read a result. It cannot tell which WoT window the player opened or when the game wrote the file. Compare the timestamps with the [Windows test log](windows-recovery.md#record-the-trials). Older gaps may need another scan with detailed logging enabled.

### Incomplete local data

| Event | What it tells you |
|---|---|
| `replay-incomplete` | Part of the replay was missing. A readable start can still be matched to a garage report. |
| `dossier-format` | A WoT file or a vehicle entry could not be read. Other recognized vehicles in the file remain available. |
| `dossier-invalid` | Hulldown skipped a saved snapshot because its identity, timestamp or core counters were inconsistent. |
| `dossier-combat-invalid`, `dossier-clock-invalid` | The snapshot can still supply core counters. The affected section cannot establish combat totals or time alive. |
| `local-details-invalid`, `achievements-invalid` | The battle remains available with the valid timing, credit pairs and achievement IDs. |
| `drill-invalid`, `drill-baseline-invalid` | History skips sets with an unreadable goal or incomplete saved attempts. A missing comparison alone leaves the set visible. |
| `*-json-invalid` | A SQLite field contained malformed JSON. The event names the data source and omits the stored text and record identifiers. |

### Other outcomes

- `replay-unsupported-mode` counts replays skipped because their mode is unsupported. Hulldown imports Random Battles (1) and keeps Frontline (27) in the library. It checks the mode in the setup and the results before validating team statistics. Older replays without a mode can still appear in the library. Skipped files do not count as unreadable or pending battles.
- `empty` means the source was checked and returned nothing. `skip` means it was skipped. `cancel` marks a canceled operation or a stale result. `retry` marks another attempt.
- A successful interprocess communication (IPC) call means the call completed. For an empty response, check the service events. HTTP 200 followed by `wg-tanks-api error` means WG rejected the request. `confirmed` means at least one valid WG response arrived during this run.
- `unconfirmed-*` means the previous process did not confirm shutdown. Check the last startup stage and unfinished operations. A crash and a computer shutdown can leave the same trace.

## Storage and privacy

- Logging is on by default. Hulldown keeps up to **1,800 entries for up to seven days** and removes expired events while running. Errors, timeouts and problem markers protect nearby entries within that limit. A burst of activity can still displace older entries. The six gap counters in the header show skipped details, lost writes, grouped entries, rotated entries, corrupt entries and overflow, in that order.
- Hulldown writes `diagnostics.jsonl` asynchronously. A separate `diagnostics-state.json` holds the startup stage and logging settings independently of SQLite. An abrupt exit can lose the latest batch. If the folder is inaccessible, export from memory before closing the window. Export requires a responsive main process.
- Switching player or region, clearing the log or turning logging off clears the buffer and local history. TXT files you saved remain where you put them. They include times, sample sizes, screen context and decision codes.

## Developer checks

The `wg:account` channel records generic IPC metadata. A completed call can carry a failed sign-in or refresh. In **Settings**, open **Diagnostics** and preview the report. The line **Last WG account issue** identifies the last account warning or failure in the retained history. Match its run and operation number with the network events below. A later successful operation can supersede an earlier warning. The separate public statistics indicator does not establish a private session.

The browser allows three minutes for consent. Its slow-operation timer allows extra time for the private read and public catalogues. Explicit cancellation is a normal event. The main process records only predefined categories and standard event metadata. Never include the browser callback URL, session file, token or private account data in a report.

| Network event | Meaning |
|---|---|
| `wg-link`, `wg-link-saved`, `wg-restore`, `wg-sync` | Operation outcome. An empty restore is normal without a saved session. A requested save that falls back to memory produces a warning instead of saved success. |
| `wg-link-cancel` | The player cancelled the pending request. |
| `wg-auth-listener`, `wg-auth-login-request`, `wg-auth-location`, `wg-auth-browser`, `wg-auth-return` | Last sign-in stage when the failure occurred. Check the loopback listener, WG request, sign-in address validation, browser launch or browser return respectively. |
| `wg-auth-blocked`, `wg-auth-timeout`, `wg-auth-wrong-player` | Incomplete or rejected sign-in, approval deadline exceeded, or selected player mismatch. |
| `wg-auth-denied`, `wg-auth-expired`, `wg-auth-unavailable` | Access denied, session expired or private data missing, or linking unavailable in this build. |
| `wg-auth-storage`, `wg-link-memory-only` | Saved session unavailable or the requested secure save was unavailable. Check the OS key store. |
| `wg-auth-request-failed`, `wg-auth-partial` | A request failed or the private profile could not be validated. A partial response lacks a usable garage or reserve list. |
| `wg-revocation-confirmed` | WG explicitly rejected the token as invalid or expired during logout or the single follow-up check. |
| `wg-revocation-unconfirmed` | No conclusive token-specific response. Check Sessions in WG Account Management. |
| `wg-revocation-active` | WG still returned private data for the player during the check. End the application session on the WG site. |
| `wg-removal-failed` | Local session removal failed. This event can accompany any remote outcome. |

The `update:control` request accepts only download, cancel or install. The main process sends `update:progress` to the application window with a phase and byte counters. Progress notifications do not create IPC trace entries. Never log the signed asset URL, staging path, manifest or Squirrel output.

Register new channels through the shared `handle` function. Maintain the [IPC policy](../src/main/services/diagnostic-policy.ts) and [allowed screens and events](../src/shared/diagnostics.ts). Record only predefined codes, counts and flags. Keep call arguments, result objects, error messages and form contents out of the log.

The `/economy` screen uses the existing `replays:economy` data channel. Validate the period and vehicle filters in the main process. The configured profile supplies the account and region. The `economy:goals` data channel validates the requested action and checks that the owner matches the active profile. Its response includes a 30-day vehicle summary and the date of the latest full replay if it confirms the Premium credit bonus. The `economy:history` data channel accepts only the active owner and a read, enable or erase action. A successful private sync in the main process can append a reading after opt-in. The renderer cannot send amounts for this history. Keep vehicle data, bonus dates, reading times, goal names, amounts, balances and filter values out of the log.

Keep `replays:map-history` and `replays:sessions` under `data`. Map history accepts a map name and a supported period, then reads up to 30 recent reports for the configured account and region. Sessions accepts an optional exclusive start-time cursor for older pages. Keep map names, coordinates, times and selected filters out of diagnostic events. Notebook entries, favourites and advice flags stay in renderer storage and must never enter diagnostic exports.

Three vehicle `data` channels read local game packages. `battle:icons` accepts a single vehicle key. `tanks:thumbnails` accepts a batch of 1 to 50 vehicle keys and returns only matching 160 by 100 PNG thumbnails. `tanks:presentation` takes no arguments and returns vehicle identifiers, tiers, classes, nation flags and mastery badges from the configured installation. The two guide icon channels take no arguments. `tanks:field-icons` belongs to `data`. Keep `tanks:setup-icons` under `network` because it can request missing equipment and perk icons from WG. Keep installation paths and image data out of diagnostics.

Run the diagnostic tests after [setting up the project](development.md#getting-started).

```sh
npm test -- diagnostics.test.ts diagnostic-bridge.test.ts diagnostic-startup.test.ts diagnostic-map.test.ts
```

### Recorded Linux checks

These results describe earlier Linux checks, including simulations and modified test packages. The [Windows recovery checks](windows-recovery.md#technical-verification) cover more file and counter cases.

| Scenario | Expected trace or result | Check and recorded outcome |
|---|---|---|
| IPC and routing | 50 channels, two excluded from automatic logging, and 12 routes | `diagnostics` and `diagnostic-bridge` matched the registrations, preload and router. |
| Early exit | One battle with a changing source and a refreshed Session view | `recovery-flow`, `replay-upgrade` and Electron in `offline-qa` mode. Three automatic scans 30 seconds apart showed pending → 1,337 damage from counters → 1,200 from the garage. The open report updated. |
| Two instances and interrupted startup | `second-instance`, `unconfirmed-vue` | Launching a second copy and interrupting the test process left both traces after restart. |
| Missing SQLite module or failed migration | `sqlite-binding` or `sqlite-migration` | Separate test packages with a missing module and a synthetic schema conflict produced distinct TXT entries. |
| Blank window and preload failure | `vue-not-ready` after 12 seconds, plus `preload` on bridge failure | Modified ASAR copies produced distinct local events. |
| Missing WebAssembly or terrain, worker failure, resource limit or battle switch | `wasm-read`, `map-missing`, `worker-crash`, `worker-limit` or `worker-replaced` | A package without WASM, `diagnostic-map` and `battle-map` covered these cases. Worker crashes and limits were simulated. |
| WG and updates | Distinct HTTP, API, malformed response, no-update and timeout events | `diagnostics`, `public-sync` and `updater` passed with simulations. A regular package also received a confirmed WG response. |
| Concurrent scans, profile switch and midnight | Shared operation number, queue, stale response rejected and fresh data loaded | Verified with `diagnostics`, `scan-store`, `public-sync` and a window reload. |
| Sleep, resume, unresponsive window and network recovery | `suspend`, `resume`, `window-response`, `offline`, `online` | `diagnostic-startup` and `smoke-diagnostics` simulated Electron and browser events. |
| Invalid IPC, interface error and marker | `failure-validation`, `window-error`, `>>> PROBLEM` with context | `smoke-diagnostics`, the menu and **Ctrl+Shift+M** in Electron confirmed the preview and persistence across restart. |
| Save, cancel, full disk and access denied | No paths or secrets, export from memory and preservation of an existing file | `diagnostics` and `diagnostic-bridge` wrote real files and simulated dialog outcomes and disk errors. |
| Rotation, overflow, corrupt entry and disabling logging | Gap counters, incident retention and deletion when disabled | `diagnostics` and two package launches also confirmed one-time detailed logging after restart. |
| Install, launch and reinstall | Restored history, working IPC, database and interface | `test:linux-install` passed with the ZIP in an isolated XDG environment. |
| Windows x64 build | WG configuration in the ASAR main process and the correct SQLite module | Forge packaging, `check-windows-build` and binary comparison ran on Linux. Testing the Squirrel installer, native Windows behavior and the game client requires separate runs. |
