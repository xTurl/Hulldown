# Player guide

[Documentation](README.md) · [Install or update](../README.md#installing-and-updating) · [Missing results](#missing-results) · [Diagnostics](diagnostics.md)

## Setup

In World of Tanks (WoT), turn on replay recording for **All battles**. Hulldown builds your history from dated `.wotreplay` files. A single file that WoT overwrites after each battle cannot preserve a session.

1. Launch Hulldown and confirm the detected replay folder. For a custom Steam library, browse to `steamapps/common/World of Tanks/eu/replays` inside that library.
2. Check the detected player and region. If several players share a folder, use the player menu to switch accounts. With an empty folder, you can enter a known account ID manually.
3. Choose English or Polish during setup, in the player menu or in **Settings**. The language changes immediately and stays on this device. Existing profiles start in English. News and archived text keep their original language.

Hulldown scans at startup and when you change the player or folder. In **Settings**, you can turn off the additional 30-second checks. If an import is partial, check the listed files, fix any access problems and retry. A full rescan also revisits older results.

### Updates and Linux installation

On Windows x64, choose **Update now** to download a signed update while you continue using Hulldown. The bar shows the downloaded size and percentage. You can cancel during the download. After verification, choose **Restart and install**. Choose **Later** to keep using your current version and reopen **Settings** to return to the banner. Closing the app normally does not install a pending update.

If you see **Download** or **View release**, use the matching installer from the [release page](https://github.com/xTurl/Hulldown-releases/releases). Older builds, portable copies and releases without a signed update package use this method. If an update fails, retry or use **Download manually**. [Verify the installer](../SECURITY.md#verify-a-download) and close Hulldown before running it. Linux updates remain manual.

Both Linux packages use the same [profile](#profile-files) under your account. Close Hulldown before switching packages. You can keep your settings and battle history without copying any files.

**AppImage (recommended for Linux x64).** Download the file and make it executable in your file manager. Alternatively, open a terminal in the download folder and use the exact filename you downloaded. For example, for version 1.16.0 run

```sh
chmod +x hulldown-linux-x64-1.16.0.AppImage
./hulldown-linux-x64-1.16.0.AppImage
```

To update, replace the AppImage and repeat the permission step. The 1.16.0 update banner offers the ZIP. For your first AppImage update, choose the new `.AppImage` file from [GitHub Releases](https://github.com/xTurl/Hulldown-releases/releases/latest).

If FUSE cannot mount the image, try `./hulldown-linux-x64-1.16.0.AppImage --appimage-extract-and-run` with your filename, or use the ZIP. To remove the AppImage, delete the file. If you also installed the ZIP, its menu entry still opens that separate copy.

**ZIP and application menu.** On Linux, `bash install.sh` runs without root privileges. It copies a new build into `${XDG_DATA_HOME:-$HOME/.local/share}/hulldown-desktop` and then switches the `current` link. Extract each new ZIP into a separate folder and run its installer. You can remove the previous build directory after closing the old app.

To uninstall a desktop menu installation, remove the following entries from `$XDG_DATA_HOME` (by default `~/.local/share`). Your profile and replay files remain on disk.

- `hulldown-desktop/`
- `applications/hulldown.desktop`
- `icons/hicolor/256x256/apps/hulldown.png`

## Read a session

Map names follow your language setting, including for previously imported battles. Maps without a known translation keep their original name. Changing languages preserves your battle history and map filters.

**Last session** groups Random Battles by start time. A gap of more than 30 minutes begins another session. Choose **Today**, **3 days**, **7 days**, **30 days** or **All random** for a different period. Day filters use the local calendar.

The tank strip covers the selected Random Battle period, including battles outside the chart or current log page. It lists tanks in order of last use, most recent first. Hover over the flag behind a tank to see its nation. Select a card to filter the results. Select it again to see them all. Use the side buttons to page through the tanks, the left and right arrow keys to move between cards, or **Home** and **End** to jump to the first and last cards.

Each card shows wins, losses, draws when present, WNX, average damage and average assistance. A question mark counts battles still waiting for a result. **Full reports** limits the strip to vehicles with verified results. **All modes** opens the replay library without the strip because some modes combine several vehicles in one result.

Totals for XP, net credits and MoE use full reports. MoE counts vehicles with at least one Mark of Excellence on the gun in those reports. A mark may predate the selected period.

Open **All tanks** to choose a vehicle by its model, Roman tier (I–XI), name or nation flag. Type the start of the name to jump to a match. Hover over a flag to see the nation name. The nation filter shows both the flag and the name.

The battle log and report show the mastery badge earned in that battle. The tank strip and recent results show the best badge from full reports in the selected period. From lowest to highest, the ranks are 3rd Class, 2nd Class, 1st Class and Ace Tanker.

Hulldown reads vehicle models, flags and badges from the game installation next to the replay folder. With an archive of replays alone, Hulldown keeps the names and statistics, shows known tiers and uses class silhouettes, country codes and badge labels (III, II, I, M) when available.

**Session** and **Monitor** show WN8, WNX, damage, assistance and win rate. In the last session, signed changes compare the selection with and without its latest battle. They require at least two full reports and no estimates or missing results in that selection. The map and time above the scores still identify the latest battle when you inspect an older one.

- Open **Details** for net credits, frags, spotting and rating coverage. Select **Full reports** to exclude estimates and pending rows. **All** brings those rows back.
- The chart shows up to 30 battles in chronological order. Each reference line uses up to 30 earlier full reports in the same tank before the selected period. Outlined bars have no baseline. Use the arrow keys to inspect a battle and **Enter** to open its report.
- Sorting applies across all pages of the battle log. **Under 2:00** filters the log to verified early destructions without changing the scores or chart.
- Choose **All battles** for the replay library. **All modes** includes older entries with an unknown mode. A Frontline battle with several vehicles appears once under **Multiple vehicles**. Open it for combined figures and the vehicle count. Rescanning the original replay corrects earlier single-vehicle results.
- Open **Monitor** for a compact view, with or without a drill. **Previous battles** opens the two earlier reports when available. Choose a [credit goal](#credit-goals) to show its progress alongside the session.

### After a battle

**Latest full report** in the last session and Monitor gives a short review and a suggestion for the next battle. It uses the newest eligible report in the chart. The time and map identify that battle even if a newer result is pending. Select **Compact view** in Monitor to hide extra detail.

**Session observation** compares up to 12 recent full reports with up to 12 earlier reports in the same session, tank and mode. Each group needs at least four eligible reports covering at least two thirds of the group. The comparison checks early destructions, penetration, damage (including assistance for light tanks) and HP balance against opponents who both dealt and received damage. It cannot establish why your results changed.

The log remembers the period, tank, full-report filter and sorting for this account and region. When you open a report from the log, use **J** for the next battle in that order and **K** for the previous one. These shortcuts pause while you edit notes or use a dialog.

### Ratings and coverage

**Account** shows the latest available [World of Tanks Rating (WTR)](https://developers.wargaming.net/reference/all/wot/account/wtr/) and [Personal Rating (PR)](https://developers.wargaming.net/reference/eu/wot/account/info/) from public WG sync. Session filters leave both ratings unchanged. Select **Sync WG data** in the player menu to refresh them.

The count beside each rating tells you how many battles contributed. A star indicates that Tomato.gg supplied fallback values for at least one tank. Hover over a WN8 or WNX score to check whether it includes results estimated from tank counters. When the lab uses fewer battles, the number beside its link counts the full reports rated by that formula. A dash means the rating is unavailable. Filtering by map changes the set of battles and has no rating multiplier.

Open the player menu to compare **Battles used** for WN8 and WNX with **Battles on WG account**. Hulldown calculates each rating from tank statistics, so a tank with missing data can lower the count for one rating. If either count is higher than the account total, Wargaming may have updated the tank statistics first. Try **Sync WG data** again in a few minutes.

| Rating | Reference data |
|---|---|
| WN8 | Hulldown caches [XVM expected values](https://static.modxvm.com/wn8-data-exp/json/wg/wn8exp.json) after the first successful download. |
| WNX | Hulldown compares damage, assistance, frags and spots with the expected totals for your tanks using the [Tomato.gg formula and color scale](https://tomato.gg/wnx). An offline copy of the [reference table](https://api.tomato.gg/api/wnx/wnx-expected-values.json) ships with the app. |

Public stats sync checks for newer values after 24 hours or on manual refresh. If a download fails, the last valid table remains available. New career points include separate coverage for WN8 and WNX. Older career points have no WNX. Session ratings are recalculated from available results.

Open **Lab** beside a score or choose **WN8 / WNX lab** in **Coach**. The lab uses full reports with matching reference values and shows their date and coverage. Try **Change past** to add 300 average damage. In **Next 5**, set a target and check the damage required with the other assumptions held fixed. WNX also lets you adjust average assistance. See [lab calculations and limits](wn8-lab.md).

## Review a battle

Select a battle in the log to open its own page. **Statistics** shows the recorded figures, credits and available damage breakdown by opponent. **Coach** opens a review for a full single-vehicle Random Battle. For light tanks, the battle comparison and the vehicle and weekly trends use damage plus assistance. The optional starter drill uses average assistance. Switch tabs without losing your selected shot. Use **Back** or press Esc to return to the list. Incomplete battles and estimates still show the available details.

Expand **Why this advice?** to see the recorded facts, the coach's observations and any hypothesis about a different decision.

### Battle notebook

**Flag questionable advice** copies the advice into a local note for the example battle. Select **Save** to keep it. Flags stay private and have no effect on coaching or scores.

Open **Notes** to mark a favourite or write a private note. When a replay position is available, **Insert position** adds the selected time and sector. The **Battle notebook** in Session lists saved battles and can show only favourites or flagged advice. The notebook stays in local profile storage, separated by account and region. Clearing that storage removes the notes.

### Recorded events

In **Statistics**, look for **Recorded events**. The two columns list **My shots** and **Hits and HP losses**, each in time order. Select a column heading to filter by outcome, including ricochets and hits for zero HP. The two columns stack when space is limited. Hover over a shot or focus it with the keyboard to highlight the opponent in the table when the recording matches the report. For a confirmed direct hit, the shot row shows the tank you hit and how much HP it lost. Zero means the recorded impact caused no immediate HP loss. The other column includes HP losses from all causes, with the responsible tank when known.

**My shots** can also show where a shell landed, including the ground, an obstacle or water. **Hit a stone surface** means the recording identifies stone but the map cannot distinguish rocky terrain from an obstacle. **Miss** requires a full result that accounts for every vehicle hit on other shots. **Unknown shot outcome** means there is too little evidence to say what happened. Select the time to review the shot.

**Hits and HP losses** also lists direct enemy hits for **0 HP**, with the attacking tank and the time the shell reached you. Friendly shots and hits on your wreck are excluded. On the timeline, a blue marker indicates a hit that cost no HP.

WoT can count more shells in a rapid burst than the replay records as timed events. The list shows both counts when they differ. A **Deflection** followed by **stopped by armor** describes two contacts from one shell. **Penetration unconfirmed** means the recording cannot establish whether the shell penetrated. A damage value alone cannot establish penetration either.

The game installation supplies local effect and shell icons, vehicle silhouettes and mastery badges. Both columns show the recorded shell type beside the time. Hover over **AP**, **APCR**, **HEAT** or **HE** for its full name. Your shot can show a shell type even when the target is unknown. A blank space means the type could not be verified or the HP loss had another cause, such as fire or ramming. Shell types also appear when reviewing the event on the map or timeline.

In either column, a **0 HP** hit can show a ricochet, a failure to penetrate or a module hit. **Track hit** identifies where the shell landed. For your own shots, **Track damaged** means the game confirmed damage to the track. It may still be intact. A shot can damage a track and fail to penetrate the hull. If the recording lacks a reliable explanation, the row keeps the HP amount alone.

When playback is available, select a row to open **Battle timeline** paused at that event. A supported original replay can show these details even after an early return to the garage, while the result is pending. When a map or route is unavailable, the event list remains readable. These events have no effect on totals or training.

**Route and shots** needs a supported original recording and the local WoT installation beside the replay folder. Select a firing point, use the arrows or move the slider. The gold arrow shows the initial shot direction. Zoom in to inspect your approach and the first few seconds after firing. Select the time beside the sector or choose **Show on timeline** to go straight to the selected shot or incoming hit.

**Incoming hits** shows direct hits that cost you HP. A red arrow appears when a recorded enemy position and projectile agree with the hit. Compare that direction with your own recent shot. When the installed map matches the recording and provides a supported collision model, you can zoom in on a nearby rock. The marker identifies part of the rock. It cannot establish where your tank would have been safe. See [supported replay versions and limits](replay-evidence.md#movement-and-shot-locations).

### Battle timeline

The **Battle timeline** tab opens paused at a moment Coach picked for review. Without a full result, you can still replay the recorded movements and events. Coach advice becomes available with a verified report. This can be near the end, for example when the last hit cost you the most HP. The Coach panel explains the choice. Select **Go to start** to rewind to the first recorded position, then press **Play**. Switching tabs keeps your place.

Drag the time slider or jump between events with the arrows. The speed button cycles through 1×, 2× and 4×. Playback covers your recorded route, which can end before the battle does.

Point at a group of vehicles and scroll the mouse wheel to zoom in up to 8×. The icons keep their size as the map expands. Hold the left mouse button and drag to move the map, even if you start over a tank. Playback continues in the area you chose. The same gestures work on **Route and shots**.

The magnifying glass returns a zoomed timeline to the full map. From the full map, click it to zoom in 2× and follow your vehicle or the tank you select.

- Select a row in **My shots** or **Hits and HP losses** beside the map to pause at that event. The list highlights the current entry during playback. Use **Show shooter** or **Track target** when a unique, currently visible vehicle is available. In narrow windows the lists appear below the player.
- Pick a key moment such as first contact, a change of position or a hit. **Watch the previous 5 s** plays the approach and pauses at the event. When Coach offers another firing position, compare the two shots and use **Back** to return.
- Open **Legend and layers** below the map for vehicle classes, routes and shot directions. Allies are green and enemies are red. Each icon sits on the vehicle's position. If several overlap, zoom in or select a tank from the list to bring it to the front. The dashed circle marks 150 m around you. The checkboxes control the route, support circle, shot and hit markers, tracked trail and suggested direction. The app remembers these layers for future replays. Hiding a layer or a team leaves the advice unchanged.
- Allies and spotted enemies outside draw range can appear anywhere on the map when the replay records their minimap positions. Select a tank to see the **Minimap** label. These positions update less often, so distances and sectors can lag behind movement. They carry no HP or gun direction.
- Your platoon mates are amber on the map and in the allied list. Their trail uses the same colour. The **Allies** switch includes your platoon, and nearby platoon mates count towards support.
- The coloured ring around each marker shows the fraction of HP left at the selected time. Select a tank to see its current and maximum HP beside its name. A missing ring means the replay could not confirm HP. You can turn off **HP rings** in **Legend and layers**.
- A small pointer beside a vehicle shows roughly where its gun was pointing at that moment. It disappears when the replay lacks a recent reading. A gun pointing your way does not prove the enemy was targeting you. Turn off **Gun directions** in **Legend and layers** to hide the pointers.
- **Possible crossfire** highlights two sectors at least 60° apart. Both enemies must be within 40–565 m and have guns pointing roughly your way. Coach checks the ground and nearby obstacles on a matching map build. It skips artillery and minimap-only positions. The warning cannot tell you whether the enemy spotted you, had reloaded or could shoot through a gap. A missing warning does not mean you are safe.
- Select a vehicle on the map or in the side-by-side lists. A white ring follows it through playback and seeking. The coloured trail shows up to 20 seconds of continuous movement. Letters for allies and numbers for enemies distinguish identical tanks in the lists. An allied count of 5/8 means five teammates have recorded positions out of eight with no confirmed loss.
- When contact ends, a grey icon with a dashed ring stays at the enemy's last known position. A small timer beside it shows the seconds since the last sighting. Select the icon to see the sector. A new sighting replaces it with a red marker. A confirmed destruction removes it. In **Legend and layers**, turn off **Seconds since last sighting** to hide the timer alone, or **Last known enemy positions** to hide both.
- Check **Entire replay** to pick a vehicle that is absent now. The coloured bar above the slider marks its recorded appearances. Use the arrows beside its name to revisit a sighting or skip to the next one. The trail ends when contact is lost. Tracking resumes automatically if the vehicle reappears. Select it again or press the cross beside its name to stop tracking.
- **Moving away from the team** and **Consider falling back** link to a moment when nearby help may have dropped off. Select **With allies** to compare the formation a few seconds earlier. The coach can point to a nearby allied sector to check. You still need to judge cover, firing lanes and whether a retreat was possible.
- Coach treats each lost contact as a possible threat for 15 seconds. The grey plus on a flank counts these enemies separately. For example, **2 / 0 +1** means two friendly vehicles, no visible opponents and one recently spotted enemy who may still be there. Older markers are for reference only.
- Turn on **Flanks** to shade the map and compare your side, including you, with recorded opponents. **Missing allied positions** means the counts are incomplete. Coach skips the flank warning while a teammate is unaccounted for. Teams starting north and south usually get west, centre and east bands. Teams starting west and east get north, centre and south. Use **Change split** for diagonal starts or unusual layouts. This also updates **Outnumbered** in Key moments. Select a band to highlight it. A band with no recorded enemies can still be dangerous.
- Expand **Support over time** to see how nearby numbers changed. Each timestamp jumps to that formation. **Watch change** replays the approach and pauses at the decision. A fall from three nearby allies to one can be worth reviewing even if the coach has no reason to suggest a retreat.
- When a manoeuvre is available, select the key moment to see a dashed gold arrow and an outlined sector. The **Manoeuvre** button toggles the arrow. The distance is measured directly to an ally at the time of the decision. The arrow disappears when playback resumes.

## Following a drill

In **Coach**, open **Review** for the last session, seven days or thirty days. Use **Explore** to compare findings and **Why this drill?** to see how Coach chose one. A short sample may yield only an observation. See the [rules for selecting evidence](insights.md).

1. **Check the examples.** Use **See why** to inspect the battles behind a suggestion or **Review battle** to open a single example. Choose **Try 5 battles** to preview a drill. From the lab, **Train for 5 battles** saves your assumptions with the drill.
2. **Check the starting point.** Confirm the tank, Random Battle format and scoring rule. The comparison uses up to 30 matching full reports in the last session. If the tank and format were absent, it uses recent history. This starting point stays fixed.
3. **Start the drill.** Choose **Start drill** to replace the suggestion beside the battle log with progress. Select **Open Monitor after starting** for a compact view. Closing Monitor keeps the drill active.
4. **Follow each attempt.** Session and Monitor show the next five matching full reports in battle order. Select a mark to inspect a battle. Surviving or lasting at least two minutes meets an opening target. A destroyed tank with no reliable timer stays unscored. Unscored full reports occupy a slot. Estimates and pending rows do not.
5. **Review the result.** Late or corrected results can change an unfinished set. The fifth full report saves a snapshot on this device for the current player and region. Four successes pass the drill. Check the change in damage and assistance before repeating. Passing alone cannot establish lasting improvement or guarantee the average or rating you modeled.

Find completed sets in **Drill history** under **Coach**. A mark opens the latest report even if the saved score predates a correction. Repeat the goal, raise an eligible numeric threshold after passing or choose another focus. Dismissing a finished drill or starting another session removes it from the live display and keeps its history.

An unfinished drill carries over between sessions. If you have attempts, **End drill** or replacing the goal asks for confirmation. Ending it keeps the individual reports and drops the unfinished set. Existing pins migrate on first use.

## Tanks and trends

- **Tanks** lets you compare the Wargaming (WG) career statistics of two vehicles or follow local results for 7, 30 or 60 days or all time. **Damage drops** flags a decline of at least 150 average damage and 20% against up to 30 earlier battles. Each sample needs at least five full reports.
- **Trends** covers sessions, maps and career progress. Select a session or map to view the underlying battles.
- In **Trends**, expand **Compare two sessions** and choose A and B. The last column subtracts B from A. **Swap** reverses the comparison. Check full reports, results and starts before comparing the numbers. Counts in parentheses show how many results contributed to each rating. Net credits use full reports only.
- **News** brings together official WoT news and patch updates.

### Choosing a tank

**What should I play?** lists up to three tanks per goal using the last 30 days. A tank needs five full Random Battle reports. When garage data is available, only vehicles in the garage qualify.

- Earnings use net credits per hour of battle time across at least five timed reports. Queue and garage time are excluded.
- WN8 requires known vehicle expectations. Consistency favours a smaller standard deviation of damage plus assistance relative to its mean.
- Practice highlights recurring early destructions, battles without damage or assistance, or poor penetration. The issue must appear at least twice and in at least a quarter of eligible battles.
- Gun marks uses the highest recorded mark count on eligible vehicles below three marks, then average damage plus assistance. The reports cannot show progress towards the next mark.

### Comparing positions

In **Trends**, open **Maps** and choose **Positions** for a map. Hulldown checks up to 30 of its newest full reports in the selected period. A readable recording and matching map files are required. Older recordings may differ from the installed map.

Compare one mode at a time and filter by spawn side, vehicle class or result. Switch between opening routes with positions at 1:30, first HP losses, loss of support and firing positions for confirmed damaging shots. Select a sector to narrow the list, then open a battle for context. A missing marker can mean missing evidence. The number of visits and damage totals alone cannot tell you which position is best.

### Economy

Open **Economy** from the main navigation to review full Random Battle reports for the active account and region. Choose the last session, today, 3, 7 or 30 local calendar days, or all time. When there are earlier results, the comparison uses the preceding session or the same number of preceding calendar days. Vehicle, tier, class and category filters apply to both periods. A filter that needs a missing vehicle classification excludes that vehicle. Sync WG data to update the vehicle catalogue.

- **Overview** shows net credits after repairs, ammunition and consumables. Move over the chart or focus it and use the arrow keys, Home or End. Each point represents a day you played, or a battle when the sample covers one active day. Choose a day in the table to open its battles. For filters covering several vehicles, choose a vehicle in the date menu. Switch the second chart between tier, damage and the distribution of net credits.
- **Vehicles** ranks your tanks by net credits per hour. This divides net credits from timed reports by their combined battle duration. Waiting in the garage is excluded. The default minimum is five full reports per vehicle in the selected period. Sorting by **Net / hour** counts only reports with recorded duration. Open **Outside the ranking** to see vehicles below the threshold. They appear automatically if none qualify. The minimum affects only this table. Select a heading to sort or use **Columns** to compare costs, results and ratings. The profitable share counts battles with positive net credits. Cost per shot divides recorded ammunition spending by shots in itemised reports. Cost per 1,000 damage uses all recorded costs.
- **Expenses** shows the battle count, total spending and average cost per battle for each vehicle. Repairs and the combined cost of ammunition and consumables add up to the total. Select **Show ammunition and consumables separately** to see the individual amounts where available. Charges reported together stay in their own column. A dash means there is no separate figure. The next scan can recover missing details from matching replays or garage reports. The report covers post-battle charges and does not track garage purchases or inventory value.
- **Premium credit bonus** in Overview compares net earnings from the same battles with and without the 50% bonus on base credits. This simulation holds expenses and all other rewards constant. It uses only replays with a verified base and multiplier. The report shows how many qualified and how often the bonus was actually applied.
- **Balance** can store the last 30 local calendar days of credit readings. After connecting, select **Enable local history**. There is no backfill. Each interval compares the WG change with net earnings from full Random Battle reports ending after the previous reading and at or before the next. Daily rows use the last reading that day. A gap may span several days. **Other changes** can include purchases, rewards, other modes, missing reports and sync delays. Late reports can change the breakdown. Select **Stop and erase history** to delete this player's readings and disable collection, including while disconnected.

When replay files use different names for the same WG vehicle, Economy combines its results. In the ranking and daily table, select a numbered report group to open the corresponding battles in Session.

Economy tips run offline. The hourly comparison needs two vehicles with at least five timed battles each. A recovery estimate uses the earning vehicle’s average net credits per battle. An ammunition warning needs at least five itemised battles in each period, full cost coverage and an increase of at least 20% per battle.

### Optional Wargaming connection

In **Settings**, open **Preferences**, check the player and region under **Wargaming account**, and select **Connect Wargaming account**. Review the permissions and choose **Continue to Wargaming** to open your browser. Sign in on Wargaming’s site and return to Hulldown. A different account is rejected. Leaving the account disconnected keeps public statistics, replay analysis and manual goals available.

After a successful wallet sync, **Discover** in Settings or the WG wallet opens a list of shortcuts. It links to the wallet, optional balance history, purchase planner and Monitor. Select **Monitor** to check active personal reserves and progress toward a pinned credit goal during a session. The garage, reserves and filtered tank statistics appear when WG supplies the corresponding data. Opening the list leaves balance recording unchanged.

Wargaming grants access to more data than Hulldown uses. You cannot select individual permissions. Hulldown checks your account ID and requests your wallet, Premium status and expiry, garage and personal reserves. It skips contacts, private clan information, mission progress and phone link status. If the full WG grant is too broad for you, cancel and use manual tracking.

- Open **Economy** and select **Overview** or **Goals** to see credits, gold, bonds and Free XP. **Last sync** shows when Hulldown read the data. Wargaming may take time to reflect a battle or purchase.
- The [WG profile](https://developers.wargaming.net/reference/eu/wot/account/info/) has a Premium flag and an expiry. [WoT and Wargaming Premium](https://worldoftanks.eu/en/news/general-news/premium-account/) are separate products. If WG confirms activity without a usable date, Hulldown shows activity alone. Otherwise, when the current status is uncertain, the latest full Random Battle replay from the last 30 days can confirm a historical +50% credit bonus. Check the game for current validity.
- **Garage** sorts vehicles by total net credits over the last 30 days. The adjacent column shows the average per battle. Vehicles without a full report appear separately below. Select a result to open the 30-day report for that tank. The wallet highlights the owned vehicle with the highest positive average per battle among those with at least five full Random Battle reports. The recommendation uses the same fixed window as **Goals**, independent of report filters. In **Tanks**, use **In garage only** to narrow the results in the current table. The corresponding shortcut in **Discover** opens **Career** with that filter applied.
- **Personal reserves** lists active and available reserves. The wallet highlights a credit reserve, prioritising an active one. For a credit reserve the panel compares up to three owned vehicles by positive net credits per battle hour over at least five timed battles each in the last 30 days. Activate reserves in WoT. Reported net credits may already include bonuses, so projections use historical earnings unchanged. **Monitor** shows reserves marked active at the last sync and hides them at their reported expiry time, even while offline. Missing inventories show a dash. Lists and counts exclude entries without a usable name. Reserves with the same description, state and expiry share one row with their combined quantity.
- Hulldown reads the official WG API on connection, on startup with a saved session, every five minutes and after changes to battle history. Select **Refresh** in the wallet to check sooner. After a network failure the last reading stays visible for this run with a warning.
- **Disconnect WG** in Settings removes the local session and requests sign-out at WG. After logout Hulldown checks once whether the former token can still read your credit balance. The check never displays or saves the amount. An explicit invalid or expired token response confirms loss of access. If the check is inconclusive or access still works, end the application session under **Sessions** in Wargaming Account Management. Switching players also clears the connection.

Hulldown never asks for your Wargaming password. It uses the system browser and a temporary return address on this computer. The live wallet, garage and reserve list stay in memory. Only the optional balance history stores WG credit readings locally. Disconnecting pauses collection and preserves saved readings for up to 30 days. Reconnecting resumes it if still enabled. The default connection lasts until you quit or WG authorization expires. Only select **Remember on this device** on a trusted computer. With your consent and secure system storage, Hulldown saves an encrypted session in `wg-session.bin` for up to seven days. The browser return address may contain a private token. Never share that address or finish a cancelled sign-in in an old tab. Read the [safety guide](wargaming-security.md) or [step-by-step sign-in instructions](wargaming-sign-in.md). Keep the session file private. The integration does not inspect or control the game process.

### Credit goals

In **Economy**, select **Goals**. Enter a name and the **total balance** you want to reach. For a vehicle, choose a suggested name or type your own and enter its price after discounts. The purchase planner rounds the required battles up to a whole number. It estimates play time from the mean duration of at least five timed battles, excluding time between battles. With a successful WG sync, goals and Monitor use the reported credits directly. Creating a goal does not save the WG balance. Disconnecting preserves your goals and restores any previous manual balance. If you have never set a manual balance, tracking pauses until you reconnect or enter one. If you have no synced wallet, enter your current garage balance manually. For example, with 4 million credits saved toward a 6 million vehicle, enter 6 million as the target. Select **Add goal**. All goals for the same player and region use that balance. Selecting a goal shows estimated battle counts for up to three vehicles with positive average earnings and at least five full reports over the last 30 days. When WG provides a garage, estimates only include vehicles matched to that garage by ID.

- Use **Show in Monitor** to track one goal alongside your session and any active drill. The progress bar opens **Goals**. Hiding a goal keeps it saved.
- In manual mode the balance adds net credits from full Random Battle reports for battles started after you saved the balance. It follows scans across sessions, independently of Economy filters. Losses and corrected results can reduce progress, even after reaching the target.
- In manual mode use **Update balance** after spending credits or receiving other rewards. Enter the new garage balance between battles. This starts counting from that point for all goals. Editing a target keeps your starting balance. Removing the last goal clears the tracked balance and keeps your battle history.

### Equipment and crew

In **Tanks**, type a vehicle name in **Equipment and crew** or open that tab on a tank page. Both this search and **Field modifications** cover the same 702 Tier VI–X vehicles in WoT PC 2.4.2. You can use them offline before playing a tank. If two vehicles have the same name, check the nation in the search results.

Compare two sets of standard equipment for Random Battles. Expand **What does each item do?** for the effects. Hulldown does not inspect your installed loadout or your crew's current perks.

Hulldown includes an offline snapshot of [Tomato.gg Loadout Analytics](https://tomato.gg/tanks/70209/amx-29-be-lier/EU?tab=loadouts) from the EU view. The number under each setup counts battles with exactly those three equipment types in any slot order. Popularity shows its rank and share of the tank's full sample, including setups with experimental devices. The footer gives the total number of battles and the date Hulldown checked the data. Damage and assistance are averages for that setup. Player skill, maps and sample size can affect those numbers.

- **Vehicle guide** identifies the 30 individually reviewed guides. Each build has its own tactical advice.
- **Role suggestions** cover the other 672 vehicles. Hulldown starts with compatible equipment for the combat role. It preserves exact matches in the published top ten. If a suggestion is missing, it picks an available standard combination with the most items in common, breaking ties by popularity. If no distinct compatible alternative has a sample, the original suggestion stays visible without figures.
- **Class suggestions** use equipment and crew data from public WG sync for vehicles outside the catalogue. Refresh **Tanks** online if specifications are missing. Newer compatibility data can rule out a set. Hulldown only shows complete, distinct combinations. Tier I has no equipment slots.

Read each crew row from left to right. Highlighted rows belong to the preceding crew member and show three additional perks that train alongside the six main perks. Crew members with the same main role follow the same training order. Role suggestions reserve Mag Mastery for vehicles that use conventional magazines with every available gun. Refreshing WG data can update the seats and mounting permissions. The training priorities and reviewed samples come with the app.

Hulldown reads equipment, perk and crew role icons from the WoT installation beside your configured replay folder. These images work offline. If an equipment or perk icon is missing, Hulldown checks its cache and can fetch the image from Wargaming. If no image is available, a simple outline symbol appears alongside the name.

### Field modifications

Open **Field modifications** next to **Equipment and crew**, or type a vehicle name in the **Field modifications** search box in **Tanks**. You can look up an unplayed tank offline. The catalogue covers 702 Tier VI–X vehicles in WoT PC 2.4.2. The 30 vehicles above and the AMX 29 Bélier have individual tips. Other vehicles use suggestions for their combat role.

Check marks show Hulldown's recommendations for Random Battles. Select either side of a pair to preview its bonuses and penalties. Select it again to skip the pair. Standard bonuses at maximum level stay visible separately. Your preview stays in place when you switch tabs for the same tank. **Restore recommendations** or leaving that tank’s details resets the preview. Hulldown never changes your vehicle in the game.

The original icons come from the same WoT installation. Choosing a modification switches its icon to the active version. If the game files are missing, the guide uses outline symbols.

## Missing results

**Left early?** Keep the original replay. After the match ends, open that battle's result from a notification in the WoT garage. Wait for the next scan or choose **Retry scan**. When the full garage result matches the recording, Coach can show the route, shots and confirmed direct hits up to the end of your recorded drive. The starting roster can identify the tank that damaged you. Enemy firing positions, platoons and team loss counts require the replay's final result. Session totals alone cannot unlock Coach.

If Coach still shows help, check your account, region and replay folder. Keep the original file. Recovery depends on WoT providing a readable result that can be matched to that battle. The [Windows recovery test](windows-recovery.md) checks which actions may help.

### What counts toward a session

| Source or status | What it contributes |
|---|---|
| Full replay or matching garage report | Individual battle stats and net credits. The next scan can pick up a newly available report. |
| Tank counters | A single missing result can be estimated when the changes match. Open a row to see which additional counters were available for that battle. |
| Local game files | Scans check the vehicle cache and `game.log` beside the replay folder. The log can show time alive even for a pending battle. Individual gross and net credits may be available when vehicle totals isolate one result. |
| Pending / No report | The replay has no final result. After 30 minutes the label changes to **No report**. Recovery continues on each scan. |
| Group only | Open the row to see the combined result. It counts only when the entire group falls inside the selection. Hulldown never divides this total among individual battles. With complete Random history, saved WG counters can supplement the local counters. |

Session credit totals, economy reports, drills and full-report comparisons require full reports. A later garage report or replay result takes priority over estimates. When a full report changes, Hulldown recalculates associated local counter estimates and withdraws any it can no longer reconcile.

**Alive / Battle** shows survival time and total battle time in minutes and seconds. Sorting uses survival time. A tilde (`~`) indicates an estimate. A bound such as `≤7:21` means the battle had already finished by that time. A dash marks an unavailable measurement. A replay ending early cannot establish match duration.

### What counters can recover

Two matching checkpoints around one battle can provide shots, hits, penetrations, damage received and blocked, and the change in tank XP. Tank XP can differ from the final award with bonuses. A matching WG baseline can restore older shooting totals and damage received. The rounded blocking average is insufficient for this calculation.

Leaving Hulldown running gives it more chances to capture vehicle counters between battles. WoT can replace old counters or rotate the log. Hulldown keeps recovered measurements in its local database, skips ambiguous matches and never imports raw log lines into the database.

The local reader supports the tested WoT EU 2.4.2.2 Random Battle garage report format and version 117 vehicle counters on Steam/Proton and in Windows AppData. It ignores unknown layouts. See [replay evidence and recovery limits](replay-evidence.md#recovering-a-partial-random-result).

## Local data and privacy

Replay files and analyses stay on your computer. The app contacts WG for public account and vehicle data, icons and game news, XVM and Tomato.gg for rating values, and GitHub for updates. Coaching runs locally without prompts, AI credentials or usage checks.

In **Settings**, open **About**. **Data sources and credits** links to Wargaming, XVM and Tomato.gg and explains what each provides.

In **Settings**, open **Data & privacy** to clear downloaded WG statistics for the active account or rescan all files without erasing battle history. Clearing the cache preserves historical progress, archived advice, both rating tables and local results. A rescan cannot reconstruct files already removed from both the library and disk.

**Upgrading from an older release.** The shared AI service has shut down. Old installations with a personal Claude key may still contact Anthropic directly. Avoid opening Coach in those versions if a key is saved. Install a release with local coaching and remove the old credential in **Data & privacy**. You can still read archived reports. Archived tank advice appears only when the player and region are known.

If the settings file cannot be parsed, Setup offers to save a private copy named `config.json.<id>.bak` before rebuilding settings. That copy may contain a legacy credential. Removing a key changes only the active configuration. Keep backups private.

[Diagnostics](diagnostics.md#storage-and-privacy) explains local event retention and manual exports. For privacy requests, send Krzysztof a private message on the [Hulldown Discord](https://discord.gg/jFCBdcpzgD). See the [privacy policy](https://hulldown.app/privacy/).

### Profile files

On Windows, paste `%APPDATA%\hulldown` into File Explorer. On Linux, open `~/.config/hulldown` or `$XDG_CONFIG_HOME/hulldown` if you set a custom configuration directory.

| File | What it contains |
|---|---|
| `config.json` | Replay folder, player, region and settings. Older profiles and their backups may contain a Claude API key. |
| `app-state.json` | The last version you acknowledged in **What's new**. |
| `cache.db` | Battle history, progress, saved drills, archived reports and downloaded statistics. Deleting this file can permanently erase history. |
| `Local Storage/` | Battle notebook entries, favourites, flagged advice and battle log preferences. A backup of `cache.db` alone omits these. |
| `diagnostics.jsonl`, `diagnostics-state.json` | Recent events, startup status and logging preferences. For support, [preview and save a diagnostic report](diagnostics.md#save-a-report). |

To back up your history, close Hulldown and copy the whole profile folder to a private location. Keep a separate copy of the original `.wotreplay` files if you want to revisit the [battle timeline](#battle-timeline).
