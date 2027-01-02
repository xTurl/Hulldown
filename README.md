# <img src="assets/icon.png" width="38" height="38" align="top" alt=""> Hulldown

Hulldown is a free, [open-source](LICENSE) desktop companion for **World of Tanks**. It reads your replays locally so you can track WN8 and WNX, review a shot on the map and [plan your next tank purchase](#economy-and-credit-goals). Coach suggests one thing to practice over your next five battles. No game mod or AI account required.

**[Download for Windows or Linux](https://github.com/xTurl/Hulldown-releases/releases/latest)** · [Try the demo](https://hulldown.app/#session) · [Player guide](docs/player-guide.md) · [Changelog](CHANGELOG.md)

![Session review with four tank cards, 12 battles, 2,146 WN8, 2,458 WNX and a coaching tip above the damage chart.](docs/images/session.png)

*In this sample session, the Leopard 1 won all three of its battles. On Redshire it dealt 4,420 damage, well above the white line marking its previous 30-battle average of 2,716.*

## Installing and updating

Choose your download on [hulldown.app](https://hulldown.app/#download) or from the [latest GitHub release](https://github.com/xTurl/Hulldown-releases/releases/latest). Check the release notes for Windows installer signing status and [verify the download](SECURITY.md#verify-a-download) before running it.

On supported Windows installations, choose **Update now** to download a signed update in Hulldown. After verification, choose **Restart and install**. If you see **Download** or **View release**, close Hulldown before running the new installer.

- **Windows 10 or 11 (x64)** — Run `Hulldown-Setup.exe`. Install over the previous version to keep your history.
- **Linux x64 · AppImage (recommended)** — Download `hulldown-linux-x64-<version>.AppImage`. In the file properties, allow it to run as a program and double-click it. To update, replace the file and give the new one execute permission.
- **Linux x64 · ZIP** — For a menu shortcut or a system without FUSE, extract `hulldown-linux-x64-<version>.zip` into a new folder. Run `bash install.sh` there to add Hulldown to the application menu or `./hulldown` to run it directly.

Both Linux packages use the same local settings and battle history. [Linux updates, troubleshooting and uninstall instructions](docs/player-guide.md#updates-and-linux-installation)

## Your first battle

1. In World of Tanks, enable replay recording for **All battles**.
2. Open Hulldown, choose English or Polish and confirm your replay folder, player and region.
3. Finish a Random Battle and open **Session**. Switch between **Damage** and **Assist** to compare each result with up to 30 earlier battles in that tank. Select a bar to open the report.

Select a tank card to filter your Random Battles. Select it again to see all tanks. The cards and filters stay in place even when a tank has only one battle. Hulldown reads the models, flags and mastery badges from your local game files when available.

Hover over WN8 or WNX to see if the score includes estimates from tank counters. Choose **Full reports** to exclude estimates and pending results. The [account ratings](docs/player-guide.md#ratings-and-coverage) at the top stay the same as you filter.

Before queueing again, check the latest full report in **Session** or **Monitor**. Open **[What should I play?](docs/player-guide.md#choosing-a-tank)** for suggestions based on your last 30 days of reports.

Open **All battles** to find Frontline replays, including combined results for battles with multiple vehicles. Hulldown skips a replay when it recognizes an unsupported mode such as Steel Hunter.

[How to read a session](docs/player-guide.md#read-a-session) · [Missing battle results](docs/player-guide.md#missing-results) · [Windows startup problems](docs/windows-recovery.md#if-hulldown-will-not-open)

## From a shot to the map

In **Statistics**, open **Recorded events** to see your shots alongside incoming hits and HP losses. Filter for ricochets or hits that did no damage. When playback is available, select an event to open the [battle timeline](docs/player-guide.md#battle-timeline) paused at that moment.

![Redshire at 3:41. The Leopard 1 has one ally within 150 m. The timeline shows when the tanks separated and when the next hit landed.](docs/images/timeline.png)

*At 3:41 on Redshire, the STB-1 was just 96 m away. By 4:09 the Leopard 1 had no allies within 150 m. Thirteen seconds later, it lost 465 HP to a shot from an IS-7.*

Zoom in up to 8× and open **Legend and layers** to follow your route, check firing directions or see how long ago an enemy was spotted. You can still [review recorded events](docs/player-guide.md#recorded-events) when the map is unavailable.

Expand **Why this advice?** to see which facts support a suggestion and what Coach thinks you could try. Use **Notes** to save the replay time and sector or mark a favourite. Choose **Flag questionable advice** and save the note to revisit it in the [Battle notebook](docs/player-guide.md#battle-notebook). In reports opened from the log, **J** and **K** move to the next and previous battle in the selected order.

## Economy and credit goals

[Economy](docs/player-guide.md#economy) uses full Random Battle reports. In **Overview**, follow your net earnings over time or switch the chart to **Income and expenses** to see where your credits went.

![Economy overview with the WG wallet, an active credit reserve and a 30-day chart showing 1,158,376 net credits from 282 battles.](docs/images/economy.png)

*In this sample, the Progetto 46 earned the most per hour of battle time. At its average of 15,116 net credits per battle, four battles would cover the 46,207 credits lost in the Centurion 7/1.*

**Vehicles** ranks tanks by net credits per hour of battle time. By default, a tank needs five reports with recorded battle durations to enter the ranking. **Expenses** shows repairs and separates ammunition from consumables when the report provides both figures.

In **[Goals](docs/player-guide.md#credit-goals)**, set the target balance to the tank’s price after discounts. Enter your current balance manually or use the latest balance from Wargaming (WG). The planner compares up to three tanks and estimates how many battles you’ll need in each based on your earnings over the last 30 days. Select **Show in Monitor** to track your progress alongside your session.

After an [optional WG sign-in](docs/player-guide.md#optional-wargaming-connection), open **Discover** in the wallet to explore your garage earnings and personal reserves. **Monitor** shows when active reserves expire. In **Balance**, enable local history to compare changes in your WG credits with battle earnings.

## After a session

- **[Try a five-battle drill](docs/player-guide.md#following-a-drill)** based on your recent openings or shooting. Track each attempt in Monitor and review the results in Coach.
- **[Explore WN8 and WNX](docs/wn8-lab.md)** by changing past results or planning your next 5, 10 or 20 battles. See how much damage you would need to reach a target.
- **[Compare two sessions](docs/player-guide.md#tanks-and-trends)** in Trends and check how many battles contributed to each rating.
- **[Compare positions](docs/player-guide.md#comparing-positions)** on a map across up to 30 reports. Check where you first lost HP or moved away from support, then open a battle for context.
- **[Plan equipment and crew training](docs/player-guide.md#equipment-and-crew)** offline for 702 Tier VI–X vehicles, including tanks you have never played. Compare two setups and check battle averages from Tomato.gg where available.
- **[Preview field modifications](docs/player-guide.md#field-modifications)** to weigh bonuses against penalties without changing your tank in the game.
- Open the player menu for **Guides & mechanics** and official World of Tanks **News**.

## Privacy and local analysis

Your `.wotreplay` files stay on your computer. Hulldown stores battle history in a local SQLite database. Coach uses local rules to [analyze full single-vehicle Random Battle reports](docs/battle-analysis.md) and [suggest a drill](docs/insights.md).

The Battle notebook stores notes, favourites and flags locally for each account and region. Flagging advice saves it for your own review. No report is sent.

Public statistics, local reports and manual credit goals work without signing in. To connect your account, open **Preferences** in **Settings**, select **Connect Wargaming account** and review the permissions before continuing in your browser.

The WG permission screen covers more than Hulldown uses. The app checks your account ID and reads credits, gold, bonds, Free XP, Premium status and expiry, garage and personal reserves directly from WG.

By default, the connection ends when you quit or the session expires. You can remember it for up to seven days with secure system storage. Select **Disconnect WG** in **Settings** to remove the saved connection and request revocation. If WG cannot confirm it, end the session in WG Account Management.

Optional balance history keeps up to 30 local calendar days of credit readings in the unencrypted database. Disconnect pauses collection. To delete the readings, open **Economy**, choose **Balance** and select **Stop and erase history**. See [sign-in security](docs/wargaming-security.md) and [the sign-in checklist](docs/wargaming-sign-in.md).

The app contacts Wargaming for public statistics, vehicle details, icons and news, XVM and Tomato.gg for rating values, and GitHub for updates.

[Privacy policy](https://hulldown.app/privacy/) · [Local data and legacy keys](docs/player-guide.md#local-data-and-privacy) · [Back up your history](docs/player-guide.md#profile-files)

## Help and feedback

For suspected security problems or exposed credentials, [contact the maintainer privately](SECURITY.md#report-a-security-problem-privately).

- **Left a battle early?** Keep the replay and open the final result in the WoT garage. The next scan can [recover a matching report](docs/player-guide.md#missing-results).
- **Scan warning?** Select **X** to hide it during automatic scans. Scan manually from the header to see the details again if the problem persists.
- **Reporting a bug?** Press **Ctrl+Shift+M** in the affected report or choose **Mark problem** in the player menu. [Preview the diagnostic report](docs/diagnostics.md#save-a-report) before deciding what to share in a [bug report](https://github.com/xTurl/Hulldown/issues). You can find the installed version in the window title.

[Documentation](docs/README.md) · [Website](https://hulldown.app/) · [Discord](https://discord.gg/jFCBdcpzgD)

## Build from source

Hulldown uses Electron, Vue 3, TypeScript and SQLite. Use Node.js 22.22.2+ on the 22.x line or 24.15.0+ on the 24.x line. The [development guide](docs/development.md) covers setup, Wargaming API configuration, architecture, tests and packaging.

## Author and license

Hulldown is an independent project by [Krzysztof (xTurl)](https://github.com/xTurl). The application code is available under the [MIT License](LICENSE). Third-party assets and game data retain their own licenses.

Game data provided by Wargaming. © Wargaming.net. All rights reserved. [World of Tanks](https://worldoftanks.eu/) · [Wargaming Support](https://wargaming.net/support/en/products/wot/)
