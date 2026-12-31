# <img src="assets/icon.png" width="38" height="38" align="top" alt=""> Hulldown

Hulldown is a free, [open-source](LICENSE) desktop companion for **World of Tanks**. It reads your replays locally so you can track WN8 and WNX, review a shot on the map and pick one thing to practice over your next five battles. No game mod or AI account required.

**[Download for Windows or Linux](https://github.com/xTurl/Hulldown-releases/releases/latest)** · [Try the demo](https://hulldown.app/#session) · [Player guide](docs/player-guide.md) · [Changelog](CHANGELOG.md)

![Hulldown session review with 12 battles, 2,146 WN8, 2,458 WNX and the final Leopard 1 battle selected on the damage chart](docs/images/session.png)

*Sample session in [Hulldown 1.16.0](CHANGELOG.md#v1160). The Leopard 1 dealt 4,420 damage on Redshire. The white mark on the last bar shows its 30-battle average of 2,716.*

## Installing and updating

Choose your download on [hulldown.app](https://hulldown.app/#download) or from the [latest GitHub release](https://github.com/xTurl/Hulldown-releases/releases/latest). GitHub also provides `SHA256SUMS` to verify your file. Updates are manual. Close Hulldown before installing a new version.

- **Windows 10 or 11 (x64)** — Run `Hulldown-Setup.exe`. Install over the previous version to keep your history.
- **Linux x64 · AppImage (recommended)** — Download `hulldown-linux-x64-<version>.AppImage`. In the file properties, allow it to run as a program and double-click it. To update, replace the file and give the new one execute permission.
- **Linux x64 · ZIP** — For a menu shortcut or a system without FUSE, extract `hulldown-linux-x64-<version>.zip` into a new folder. Run `bash install.sh` there to add Hulldown to the application menu or `./hulldown` to run it directly.

Both Linux packages use the same local settings and battle history. [Linux updates, troubleshooting and uninstall instructions](docs/player-guide.md#updates-and-linux-installation)

## Your first battle

1. In World of Tanks, enable replay recording for **All battles**.
2. Open Hulldown, choose English or Polish and confirm your replay folder, player and region.
3. Finish a Random Battle and open **Session**. Switch between **Damage** and **Assist** to compare each result with up to 30 earlier battles in that tank. Select a bar to open the report.

[How to read a session](docs/player-guide.md#read-a-session) · [Missing battle results](docs/player-guide.md#missing-results) · [Windows startup problems](docs/windows-recovery.md#if-hulldown-will-not-open)

## From a shot to the map

In **Statistics**, open **Recorded events** to see your shots alongside incoming hits and HP losses. Filter for ricochets or hits that did no damage. When playback is available, select an event to open the [battle timeline](docs/player-guide.md#battle-timeline) paused at that moment.

![Redshire at 3:41. The Leopard 1 has one ally within 150 m. The timeline shows when the tanks separated and when the next hit landed.](docs/images/timeline.png)

*At 3:41 on Redshire, the STB-1 was just 96 m away. By 4:09 the Leopard 1 had no allies within 150 m. Thirteen seconds later, it lost 465 HP to a shot from an IS-7.*

Zoom in up to 8× and open **Legend and layers** to follow your route, check firing directions or see how long ago an enemy was spotted. You can still [review recorded events](docs/player-guide.md#review-a-battle) when the map is unavailable.

## After a session

- **[Try a five-battle drill](docs/player-guide.md#following-a-drill)** based on your recent openings or shooting. Track each attempt in Monitor and review the results in Coach.
- **[Explore WN8 and WNX](docs/wn8-lab.md)** by changing past results or planning your next 5, 10 or 20 battles. See how much damage you would need to reach a target.
- **[Compare tanks and trends](docs/player-guide.md#tanks-and-trends)** across sessions and maps. Open the battles behind a change in performance.
- **[Review your economy](docs/player-guide.md#economy)** to rank vehicles by net credits per hour and compare spending on ammunition, repairs and consumables.
- **[Plan equipment and crew training](docs/player-guide.md#equipment-and-crew)** offline for 702 Tier VI–X vehicles, including tanks you have never played. Compare two setups and check battle averages from Tomato.gg where available.
- **[Preview field modifications](docs/player-guide.md#field-modifications)** to weigh bonuses against penalties without changing your tank in the game.

## Privacy and local analysis

Your `.wotreplay` files stay on your computer. Hulldown stores battle history in a local SQLite database. Coach uses local rules to [analyze full single-vehicle Random Battle reports](docs/battle-analysis.md) and [suggest a drill](docs/insights.md).

[Optional WG sign-in](docs/player-guide.md#optional-wargaming-connection) opens Wargaming in your browser. The WG permission screen covers more than Hulldown uses. The app checks your account ID and reads credits, gold, bonds, Free XP, Premium status and expiry, garage and personal reserves directly from WG. You can use local reports and track credit goals manually without signing in.

By default, the connection ends when you quit or the session expires. You can remember it for up to seven days with secure system storage. Disconnect in **Settings** to remove the saved connection and request revocation. If WG cannot confirm it, end the session in WG Account Management.

Optional balance history keeps up to 30 local calendar days of credit readings in the unencrypted database. Disconnect pauses collection. To delete the readings, open **Economy**, choose **Balance** and select **Stop and erase history**. See [sign-in security](docs/wargaming-security.md) and [the Polish safety guide](docs/wargaming-bezpieczenstwo.md).

The app contacts Wargaming for public statistics, vehicle details, icons and news, XVM and Tomato.gg for rating values, and GitHub for updates.

[Privacy policy](https://hulldown.app/privacy/) · [Local data and legacy keys](docs/player-guide.md#local-data-and-privacy) · [Back up your history](docs/player-guide.md#profile-files)

## Help and feedback

If something goes wrong, press **Ctrl+Shift+M** in the affected report. [Preview the diagnostic report](docs/diagnostics.md#save-a-report) before deciding what to share in a [bug report](https://github.com/xTurl/Hulldown/issues).

[Documentation](docs/README.md) · [Website](https://hulldown.app/) · [Discord](https://discord.gg/jFCBdcpzgD)

## Build from source

Hulldown uses Electron, Vue 3, TypeScript and SQLite. Use Node.js 22.22.2+ on the 22.x line or 24.15.0+ on the 24.x line. The [development guide](docs/development.md) covers setup, Wargaming API configuration, architecture, tests and packaging.

## Author and license

Hulldown is an independent project by [Krzysztof (xTurl)](https://github.com/xTurl). The application code is available under the [MIT License](LICENSE). Third-party assets and game data retain their own licenses.

Game data provided by Wargaming. © Wargaming.net. All rights reserved. [World of Tanks](https://worldoftanks.eu/) · [Wargaming Support](https://wargaming.net/support/en/products/wot/)
