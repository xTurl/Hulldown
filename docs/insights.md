# How the local coach selects evidence

[Documentation](README.md) · [Follow a drill](player-guide.md#following-a-drill) · [Replay evidence](replay-evidence.md) · [Benchmarks](#reproducing-the-measurements)

[Session review](../src/main/services/session-review.ts) loads the active account's local reports. [The evaluator](../src/main/coach/insights.ts) uses the selected games, earlier reports and the time window. It needs no Wargaming career stats, network access, language model, subscription or API key. Cached encyclopedia entries enable class-specific comparisons. A battle without a rating can still contribute to coaching.

## Reading a recommendation

In the fictional E 50 M regression test, 4 of 8 timed battles ended in destruction before 2:00, versus 3 of 30 earlier battles. The difference is 40 percentage points. Average damage fell from 2,470 to 1,820. Review the four early exits, pick a route back to cover before taking the first shot, and check both damage and assistance after the next five battles. The numbers establish a change in outcomes. They cannot establish where the player drove, why they died or which shell they chose.

The evidence list contains one to three previews and IDs for paging through every relevant selected battle. For a decline in openings this means all early exits. For a rate comparison it means every qualifying battle, ordered with examples of the shift first. A long-session comparison includes both halves. Reference numbers are computed before chart and log pagination.

## Eligibility and scope

| Data | Eligible use |
|---|---|
| Full Random replay or matching garage report, including a result that arrived later | Session totals, training, comparisons and debriefs. An exact record requires a final result, no estimation flag and a replay, garage or legacy unlabeled source. |
| Single reconciled counter difference | Combined figures only for coaching purposes. An estimate never supplies a shot, timer or drill attempt. |
| Reconciled group of gaps | Combined totals only if every gap fits the selected period, vehicle and map. Individual rows stay pending. |
| Incomplete result or unsupported result fields | Start time and coverage. Open a garage result and scan again when possible. |
| [XVM and Tomato.gg expected values](wn8-lab.md) | WN8 and WNX each use their own reference table. A complete report can qualify for one rating, both or neither. |

New replay imports with missing health, outcome, damage, spotting, defence, assist, kill or firing counters stay pending for reconciliation. Missing duration or lifetime excludes timing evidence. Earlier releases flattened some absent fields into stored zeroes. The original distinction cannot be inferred from those database rows. See the [replay evidence matrix](replay-evidence.md) for format limits.

The chart and tank summary use up to 30 earlier complete Random Battles on the exact tank key before the selected period. Ranked coaching comparisons additionally require a matching gameplay type and exclude references older than 90 days. The exact replay key preserves vehicle revisions. A recent reference limits drift but cannot rule out balance patches. Class and tier come from the available local vehicle dictionary. A gap of more than 30 minutes separates sessions. Day selections use local calendar boundaries, including daylight-saving transitions.

In **Last session**, Hulldown measures the latest battle's contribution by subtracting that report from its tank's totals and recalculating the averages, WN8 and WNX. Log sorting and the 30-bar chart limit have no effect. The selection must contain at least two full reports and no estimates or pending rows. Choose **Full reports** to exclude those rows. Each rating needs a value for the latest battle, the preceding sample and the current selection to show a change.

## Heuristics

These are practical thresholds for selecting one exercise. They have no statistical confidence interpretation. Requiring several games, usable coverage and repeated movement limits the influence of a lucky battle, one very bad report or a long gap in the history.

- **Coverage.** A ranked comparison needs at least four current and five earlier reports for one tank and mode. Fewer than two thirds of recorded starts with full results on that vehicle suppress training recommendations. With little history, the coach shows a neutral observation.
- **Opening.** Require valid timers in at least 75% of each sample. Destruction with a positive lifetime below 120 seconds and no longer than the match counts as an early exit. The worse sample must have at least two such games and a rate of 25% or more. A change requires 15 percentage points. This separates 4/8 vs 3/30 from 2/8 vs 6/25. A gain in survival accompanied by a drop of more than 20% in combined damage and assistance does not earn another survival drill.
- **Vehicle.** Average damage must move by at least 150 and 20%. Assistance must move by 100 and 25%. Absolute floors avoid exaggerated signals around zero. More than half the current reports must also move in the same direction from the earlier median by at least half the threshold. This protects both sides against isolated outliers.
- **Shooting.** For known direct-fire classes, require ordered counters (shots ≥ direct enemy hits ≥ penetrations ≥ 0), at least five shots for accuracy or four direct hits for penetration, and 60% eligible reports in each sample. Compare pooled hits/shots or penetrations/hits. Require a 12-point shift plus the same median test. Artillery and unknown classes are excluded because direct hits alone cannot explain splash damage. Damage remains a separate result.
- **Long sessions.** Split at least ten full reports chronologically. Omit an odd middle report and require at least four eligible reports per half on the same vehicle and mode. Compare damage, assistance, shooting and lifetime. Lifetime requires a shift of 45 seconds and 20%, and similar average match lengths within 20%. Wins and losses do not enter the test.
- **Maps and classes.** Compare a repeated map on one tank against its earlier all-map figures. Compare classes only across two or more eligible tanks of the same tier and gameplay type. Weight each historical average by the current number of games in that tank. Require consistent shifts across the tanks. For lights, compare assistance and show spotting. For heavies, show reported blocking alongside damage. Include base resets when recorded.
- **Recurrence.** Within the preceding 30 local reports, compare the selected sample and the preceding week independently with earlier games in the prior 30 days. Require five reports in each historical group. The coach only calls a repeated shift if both comparisons pass in the same direction.
- **Ranking.** Prefer trainable findings. Rank by change divided by its threshold (capped at 3), multiplied by sample weights saturating at eight current games, ten references and four repetitions. Give actionable opening and firing changes weights of 1.6 and 1.2 respectively. Discount narrower session-half and map findings to 0.75. Display the strongest example per family or vehicle and firing metric. Unchanged sessions can lead with the highest combined result, including a loss.

A debrief can flag one result. The separate weekly and tank summaries describe repeated absolute events with at least four eligible games, two occurrences, 25% frequency and coverage of two thirds. Weekly damage comparisons use five games on both sides of the calendar boundary and the median safeguard. These descriptive counts have a different purpose from a change relative to a personal reference.

## Battle and tank feedback

With [reconciled replay details](replay-evidence.md#reading-a-full-random-replay), the coach leads with an observation and one action. It prioritizes fighting alone against at least three enemies, then losing the vehicle with a lead of at least four vehicles. It also checks for at least two direct hits received from one opponent who took at least 40% of starting HP with no damage dealt back, unseen damage of at least 40% of starting HP, and two or more direct hits without a penetration against one opponent. Each recommendation is a suggestion for the next engagement. The reader cannot establish that an observed result was avoidable. A favorable exchange can be highlighted when it accounts for at least 20% of damage dealt.

Practice looks at the most recent variant within the 20 full reports. At least five measured replays and two-thirds coverage are required. The last ten measured replays supply a frequency. A recurring issue requires at least two cases and at least 25% of that sample. The first check is loss of at least half the initial HP to unseen enemies. The displayed share sums unseen damage and all received damage across the full measured sample. A separate check for repeated high losses to one opponent requires five games with opponent details. These observations never alter drill scoring.

The optional [route and firing position view](replay-evidence.md#movement-and-shot-locations) compares the player's own positions in one completed game. An opening return is highlighted only for a continuous route before the first shot, at least a minute elapsed, at least 400 m traveled and a point at least 250 m from spawn. The shot must be within 150 m of spawn and the route length at least three times that displacement. The suggestion depends on the player’s intended sector. Scouting or reacting to enemy movements could justify the detour. The map observations are separate from session ranking, saved lessons and drill scoring.

The debrief and the tank's Practice panel show direct hits per shot and penetrations per direct hit. Each rate uses the shooting minimums above and needs two thirds of the selected reports to qualify. The count of shots without a direct hit and the count of hits without penetration appear together only when both samples contain exactly the same battles.

The marker on a battle's bar shows the pooled rate from at least five eligible earlier reports for the same tank key and mode in the 90-day reference. When no absolute issue takes priority, a difference of at least 12 percentage points can explain a single battle. The largest drop takes priority over a gain. This comparison cannot create a drill or establish a trend.

Practice uses up to 20 full Random Battle reports for the vehicle. It can compare shots and penetrations in the highest-damage battle with the averages in at least five other qualifying reports for that variant and mode. The comparison excludes the highlighted battle even when it happened in the middle of the selection. Assistance and combined results remain available when shooting cannot be assessed. Estimated results never supply a training observation.

## Reproducing the measurements

Run `TZ=Europe/Warsaw node scripts/benchmark-coach.mjs` from the repository root after installing the project's Electron dependencies. The script creates an isolated SQLite file, blocks fetch and uses the existing native module. The fixture has 50,000 synthetic games, 100 vehicle definitions, five tanks in the latest session, a ten-row log page and no XVM table. Each refresh inserts the same additional result inside a savepoint and rolls it back after reading the review.

The historical measurements below compare the original queries with the optimized queries described after the table. They used Linux x64, Electron 41.1.1 in Node mode and better-sqlite3. Times cover the synchronous main-process `getSessionReview` call. Directory scans, insertion, IPC transport and Vue rendering are outside this measurement.

| Selection | Calls | Median before → after, ms | p95 before → after, ms | JSON bytes before → after |
|---|---:|---:|---:|---:|
| Last session, 20 games | 31 | 1.34 → 1.10 | 5.13 → 2.62 | 18,852 → 27,518 |
| After game 21 | 31 | 1.22 → 0.93 | 1.51 → 1.48 | 19,439 → 28,125 |
| Seven days, 140 games | 31 | 19.06 → 4.50 | 21.21 → 5.56 | 55,551 → 62,500 |
| Thirty days, 600 games | 31 | 18.90 → 8.35 | 19.94 → 10.25 | 55,648 → 64,931 |
| All Random Battles | 5 | 46.16 → 48.90 | 46.96 → 49.06 | 58,149 → 53,599 |

The first latest-session call took 6.57 → 4.62 ms. Median process CPU for that selection was 1.38 → 1.23 ms and the median immediate JS heap change was 604 → 370 KiB. For 30 days, heap change rose from about 1.6 to 4.3 MiB. This measure is sensitive to garbage collection and does not measure retained memory. JSON byte count approximates payload size. Electron uses structured cloning. All-time reviews still scan the full selection for totals and can occupy the main thread for several frames.

Earlier reports now share one prepared statement and a narrow projection. Example lookups use SQLite integer primary keys instead of scanning the active account. All-time summaries skip pattern evaluation. The new analysis runs when the existing review is requested and introduces no background polling.
