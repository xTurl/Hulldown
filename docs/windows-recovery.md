# Recovering battle results on Windows

[Documentation](README.md) · [Save a diagnostic report](diagnostics.md#save-a-report) · [Startup problems](#if-hulldown-will-not-open)

## Left the battle early?

**Coach needs a full report for that specific single-vehicle Random Battle.** If you returned to the garage early, Hulldown can still recover the result when World of Tanks (WoT) makes it available later. Session totals and counter estimates alone cannot unlock the review.

1. Wait for the match to end. Try opening that battle's result from a notification in the WoT garage.
2. Wait for the next Hulldown scan or choose **Retry scan**. In **Session**, select **All** if the filter is visible so you can see pending results and estimates.
3. Find the battle and select **Coach**. If you see help, check your account, region and replay folder. Keep the original `.wotreplay` file and retry once the game has finished writing.

A missing file, an unsupported layout or several possible matches can prevent recovery. We still need to establish which WoT actions, if any, cause the client to save a report. The test below separates those actions from ordinary background updates.

## If Hulldown will not open

- Record where the failure occurred. Distinguish an installer error, a shortcut that does nothing and a blank window. Include the package version, time, error code and a short excerpt with usernames and paths removed.
- Paste `%APPDATA%\hulldown` into the File Explorer address bar. Check the modification times of `diagnostics.jsonl` and `diagnostics-state.json`. On Linux the corresponding directory is usually `~/.config/hulldown`.
- Open the files locally in a text editor. If you cannot export a report, the last `stage` value and the final event codes are enough. Review them before sharing. Keep the profile directory, memory dumps and system logs private.

An installer or runtime failure before Hulldown starts can leave no trace. Disabled logging and missing permissions can also explain missing files. If you can reopen the app, [save a diagnostic report](diagnostics.md#save-a-report).

## Test an early return to the garage

### Prepare the test

1. Start Hulldown before launching the game. Confirm the player, region and folder containing dated `.wotreplay` files, especially if the game is on another drive. Enable recording for **All battles** in WoT.
2. Record the WoT and Hulldown versions, the launcher (Wargaming Game Center or Steam) and your time zone. In Hulldown, select **Session → All**. Enable **Scan every 30 seconds while Hulldown is open** for trials K through D.
3. Play a **separate single-vehicle Random Battle for each row**. Stay until the end for control K. In the other trials, return to the garage after your tank is destroyed. Record the battle start and end times.

### Record the trials

After the match ends, allow similar observation periods before and after each action, ideally two 30-second scans on each side. Avoid opening other windows. Note when you return to Hulldown because bringing it back into focus can trigger a scan.

Follow the same row in the battle log. Record the time of each change and use one of these descriptions — **no entry**, **pending**, **counter estimate**, **full replay** or **full garage report**. If a full result appeared before the action you wanted to test, repeat that trial with a new battle. Compare with A before attributing a change to a click.

| Trial | Action | Start / end | Before → after with times | Review matches? |
|---|---|---|---|---|
| K | Stay in the battle until it ends. Check the result after a scan. | | | |
| A | Stay in the garage for at least two scans without opening statistics. | | | |
| B | Open only the overall session statistics in WoT. | | | |
| C1 | Open this battle's result from WoT notifications or history. Stay on the first tab. | | | |
| C2 | In a new battle, open the result and switch to the detailed view in WoT. Record both click times. | | | |
| D | Open only **Session** and **Statistics** or **Details** in Hulldown. | | | |
| E | Turn off automatic scans **before the battle**. After the match, rescan, open that result in WoT, check the status and rescan again. Restore the original setting. | | | |

### Check the result

- Open **Coach** and **Statistics**. Compare the map, tank, time, damage and outcome with WoT. Verify that only one entry exists for the battle. Routes and shots also need a [supported recording](replay-evidence.md#movement-and-shot-locations). Counter estimates never count toward a drill.
- At the first discrepancy, press **Ctrl+Shift+M** in the affected window. Open **Settings → Diagnostics**, preview the report and save it. If needed, repeat the trial with [detailed logging](diagnostics.md#save-a-report) enabled for 15 minutes.
- Share one reviewed TXT with a short description, the completed table, versions, launcher and time zone. Refer to battles by trial letter. Keep player names, paths, game files and your profile private.

## Technical verification

QA builds with `offline-qa` disable WG downloads. They can test imports, garage reports and local counters. `configured` means the build has a Wargaming application ID. Testing live WG counters requires a successful service response. Keep the ID out of test reports.

After [setting up the project](development.md#getting-started), run the recovery tests from the repository root on Windows or Linux.

```sh
npm test -- recovery-flow.test.ts wot-cache.test.ts replay-upgrade.test.ts replay-retry.test.ts local-results.test.ts abandoned-backfill.test.ts scan-store.test.ts
```

### Recorded Linux checks

| Scenario | Expected trace or result | Check and recorded outcome |
|---|---|---|
| Wargaming Game Center and Steam, other drives and non-ASCII paths | The roaming profile is independent of the game directory. | `wot-cache` passed with simulated Windows paths and a second Steam library on Linux. |
| Missing folder, empty folder, access denied or unknown layout | Distinct `garage-missing`, `garage-empty`, `garage-denied` and `garage-format` events. | `recovery-flow` passed with a simulated permission error. |
| Locked file or incomplete block | `replay-busy` or `replay-incomplete`, a retry, then `saved-replay`. | `recovery-flow` passed with a simulated lock. |
| Temporary file overwritten with the same or another tank | `temp-unmatched` prevents an incorrect assignment. | `recovery-flow` passed. |
| Early return, WG unavailable and late report | `saved-setup`, `saved-dossier` and `saved-garage` for the same battle. | `recovery-flow` passed with synthetic files and a reopened SQLite database. |
| Two possible starts or conflicting vehicle, map or arena | `garage-ambiguous` or `garage-mismatch` prevents an incorrect review. | `recovery-flow` passed, including a missing file and a simulated lock. |
| WG unavailable or delayed | `wg-retry`, `counters-unchanged` and `saved-wg`. | `recovery-flow` and `replay-retry` passed with a simulated service. |
| Earlier WG snapshot lacks a region | The pair yields no new estimate. | `recovery-flow` passed. |
| Previous battle still in progress at the WG baseline | Its result stays out of the next replay. | `abandoned-backfill` passed. |
| Two starts before the counters update | The total applies only to both starts together. | `local-results` passed. |
| Matching temporary file, different regions and modes | The original row identity and correct source are preserved. | `replay-upgrade` passed. |

The fixtures cover the [EU 2.4.2.2 garage layout and vehicle counters 24/117](replay-evidence.md#input-boundaries). Verifying the current client requires an in-game trial. For an unknown layout, an account that fails to match the server or a missing baseline, repeat with detailed logging enabled before the battle.

The [Windows installer workflow](../.github/workflows/build-windows.yml) runs separately on isolated GitHub-hosted Windows runners. The local test command above covers recovery logic only.
