# Hulldown

Hulldown is a desktop companion for **World of Tanks** on Windows and Linux. It reads your replays, tracks session WN8 and WNX, and helps you choose one thing to practice in your next five battles. Coaching runs on your computer. No game mod or AI account is required.

**[Download the latest release](https://github.com/xTurl/Hulldown-releases/releases/latest)** · [Website](https://hulldown.app/) · [Documentation](docs/README.md) · [Changelog](CHANGELOG.md)

![Session review showing WN8, WNX, damage and assistance above a chart and battle log for 12 sample battles](docs/images/session.png)

*In this fictional session, the Leopard 1 dealt 4,420 damage on Redshire. The white line on the last bar marks its average of 2,716 over the previous 30 battles.*

## Installing and updating

Choose your download from [GitHub Releases](https://github.com/xTurl/Hulldown-releases/releases/latest) or follow the update banner in the app. Updates are manual. Close Hulldown before installing a new version.

- **Windows x64** — Run `Hulldown-Setup.exe`. To update, install over the previous version to keep your history.
- **Linux x64** — Extract the entire `hulldown-linux-x64-<version>.zip` into a new folder. Open it and run `bash install.sh` for a desktop menu entry or `./hulldown` for portable use.

## Your first battle

1. In World of Tanks, enable replay recording for **All battles**.
2. Open Hulldown, choose English or Polish and confirm your replay folder, player and region.
3. Finish a Random Battle and open **Session**. Select **Statistics** for the numbers or **Coach** for a review of a full single-vehicle report.

[Player guide](docs/player-guide.md) · [Missing battle results](docs/player-guide.md#missing-results) · [Windows startup problems](docs/windows-recovery.md#if-hulldown-will-not-open)

## After a session

- **[Review a battle](docs/player-guide.md#review-a-battle)** to see the damage breakdown by opponent when available. Supported recordings also show your route, firing positions and incoming hits.
- **[Try a five-battle drill](docs/player-guide.md#following-a-drill)** based on your recent openings or shooting. Follow each attempt in Monitor and revisit the results in Coach.
- **[Explore WN8 and WNX](docs/wn8-lab.md)** by changing past results or planning your next 5, 10 or 20 battles. See how much damage you would need to reach a target.
- **[Plan equipment and crew training](docs/player-guide.md#equipment-and-crew)** offline for 702 vehicles. Compare two setups, check battle averages from Tomato.gg where available and see which perks to train first.
- **[Compare tanks and trends](docs/player-guide.md#tanks-and-trends)** across sessions, maps and days. Open the battles behind a change in performance or credits.

## Privacy and local analysis

Replays stay on your computer. Hulldown stores history in a local SQLite database and uses local rules to [analyze a battle](docs/battle-analysis.md) and [choose a drill](docs/insights.md). It contacts Wargaming for public statistics, vehicle details, icons and news, XVM and Tomato.gg for rating values, and GitHub for updates.

If something goes wrong, press **Ctrl+Shift+M** in the affected report. [Preview the diagnostic report](docs/diagnostics.md#save-a-report) before deciding what to share in a [bug report](https://github.com/xTurl/Hulldown/issues).

[Privacy policy](https://hulldown.app/privacy/) · [Local data and legacy keys](docs/player-guide.md#local-data-and-privacy)

## Build from source

Hulldown uses Electron, Vue 3, TypeScript and SQLite. Use Node.js 22.22.2+ on the 22.x line or 24.15.0+ on the 24.x line. The [development guide](docs/development.md) covers setup, Wargaming API configuration, architecture, tests and packaging.

## Author and license

Hulldown is an independent project by [Krzysztof (xTurl)](https://github.com/xTurl). The application code is available under the [MIT License](LICENSE). Third-party assets and game data retain their own licenses.

Game data provided by Wargaming. © Wargaming.net. All rights reserved. [World of Tanks](https://worldoftanks.eu/) · [Wargaming Support](https://wargaming.net/support/en/products/wot/)
