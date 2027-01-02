# Hulldown

Electron + Vue desktop app for World of Tanks. Replays feed local SQLite history.

## Working efficiently

- Use `rg` to locate relevant code. Read small sections and avoid rereading unchanged files.
- Consult only the relevant topics in the [docs index](docs/README.md) or [development guide](docs/development.md).
- During iteration, run focused tests with `npm test -- <filter>`. Use the [test guide](docs/development.md#tests) for broader checks.
- For long logs, inspect the first failure and nearby lines. Expand as needed and verify the exit status.

## Project rules

- Keep [README.md](README.md) and the affected pages in [docs/](docs/README.md) current in the same change as the behavior, requirements or instructions they describe. Do this continuously, including between releases.
- Whenever the UI changes, update the README walkthrough and [recapture every affected screenshot](docs/development.md#documentation-and-screenshots) in the README and docs from the current UI with fictional data. Verify captions, alt text and links. Review all screenshots before every release, including patches.
- Always write repository documentation, security policies, release notes, comments, scripts, CLI output and other maintainer-facing text in English, even when chatting in Polish. Preserve intentional localization, language tests, sample data and proper names.
- Keep the renderer sandboxed with Node integration off. Never expose legacy keys to the renderer or accept new ones.
- Keep IPC handlers, Zod validators, preload, `src/shared/types/global.d.ts` and the [diagnostic policy](docs/diagnostics.md#developer-checks) in sync.
- Coaching stays deterministic and offline. Use cached data for analysis. Refresh public stats and rating tables during public sync.
- Scope player data to the configured account. Preserve battle history on cache clears and rescans. Keep combined Frontline totals separate from single-tank results.
- Drills use account and region. Allow one active pin per owner. Import legacy pins only on first access. Freeze completed sets and show corrected reports separately. Exclude counters and estimates from scoring.

## Task-specific checks

- Use a Node version supported by `package.json`. Keep English and [Polish UI text](docs/development.md#translations) in sync.
- For installer changes, review [installer dependencies](docs/development.md#installer-dependencies), run `npm test -- desktop-package` and test both platform makers.
- For version bumps, update `CHANGELOG.md` and `src/shared/release-notes.ts`. Follow [Releases](docs/development.md#releases) and run `npm run check:release-docs`.
