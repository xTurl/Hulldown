---
name: hulldown-release-notes
description: >-
  Keeps Hulldown release docs in sync: What's new modal (src/shared/release-notes.ts)
  and CHANGELOG.md must match package.json on every version bump. Use when cutting a
  release (npm run release, release-it, version bump, git tag v*), when the user mentions
  What's new, release notes, or changelog, or before any chore: release commit.
---
# Hulldown release notes & changelog

Every shipped version needs **two** user-facing docs plus a passing check:

| File | Purpose |
|------|---------|
| `src/shared/release-notes.ts` | In-app **What's new** modal (`RELEASE_NOTES`) |
| `CHANGELOG.md` | Full history (linked from the modal) |
| `package.json` `version` | Source of truth after release-it bump |

Run `npm run check:release-docs` before committing a release. CI enforces this on every push.

## When to run (mandatory)

Do this **before** `npm run release:patch|minor|major` or any manual version/tag:

1. Determine the **target version** (next patch/minor/major from current `package.json`).
2. Update both doc files for that version.
3. Validate: `npm run check:release-docs -- --next patch` (or `minor` / `major`).
4. Stage doc files, then run release-it.

If the user ships fixes without asking for a release, still update docs when `package.json` version changes.

## `release-notes.ts` format

Add a **new object at the top** of `RELEASE_NOTES` (newest first):

```typescript
{
  version: '1.12.3',           // no "v" prefix — must match package.json exactly
  title: 'Short headline',     // one line, user-friendly
  highlights: [                // 2–5 bullets, plain language, no PR numbers
    'What changed and why it matters to players',
  ],
},
```

Rules:
- **Player-facing only** — no CI/tooling/internal refactors unless users notice them.
- **Patch releases with only internal fixes** — use generic copy (e.g. stability, minor bug fixes, polish); keep technical detail in `CHANGELOG.md` only.
- Use en-US copy (rest of release notes are English).
- Do not remove older entries.

## `CHANGELOG.md` format

1. Move finished items out of `## Unreleased` into a new section **`## vX.Y.Z`** (with `v` prefix).
2. Leave `## Unreleased` empty or with in-progress bullets only.
3. Match the style of existing sections (`**Fixes**`, `**Features**`, etc.).

Example:

```markdown
## Unreleased

## v1.12.3

**Fixes**

- Abandoned battles get stats from the Wargaming API when the replay has no result block
```

Derive bullets from `git log vPREVIOUS..HEAD` — group by theme, skip `chore: release` commits.

## Release-it workflow (checklist)

```
- [ ] git log since last tag reviewed
- [ ] CHANGELOG.md — ## vNEXT section added, Unreleased trimmed
- [ ] release-notes.ts — RELEASE_NOTES entry for NEXT at top of array
- [ ] npm run check:release-docs -- --next patch   (adjust bump type)
- [ ] git add CHANGELOG.md src/shared/release-notes.ts
- [ ] npm run release:patch   (or minor/major)
- [ ] npm run check:release-docs   (confirms after bump)
```

`.release-it.json` runs `after:bump` → `check:release-docs`; the release **fails** if docs are missing.

## Quick validation commands

```bash
npm run check:release-docs                 # current package.json version
npm run check:release-docs -- --next patch # upcoming patch (pre-release)
```

## Common mistakes

| Mistake | Fix |
|---------|-----|
| Only updated CHANGELOG | Add matching `version: 'X.Y.Z'` in `release-notes.ts` |
| Version string `'v1.12.1'` in release-notes | Use `'1.12.1'` (no `v`) |
| CHANGELOG heading `## 1.12.1` | Use `## v1.12.1` |
| Release-it bumped version but docs still name old version | Pre-write docs for **next** version before release-it |

## Related code

- Modal UI: `src/renderer/components/WhatsNewModal.vue`
- IPC: `app:whats-new` in `src/main/ipc/handlers.ts`
- Tests: `src/__tests__/release-notes.test.ts`
