/**
 * Ensures package.json version has matching What's new + CHANGELOG entries.
 *
 * Usage:
 *   node scripts/check-release-docs.mjs              # validate current package.json version
 *   node scripts/check-release-docs.mjs --next patch # validate docs for upcoming patch release
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readVersion() {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  return pkg.version;
}

function bumpVersion(version, type) {
  const [major, minor, patch] = version.split('.').map(Number);
  if (type === 'major') return `${major + 1}.0.0`;
  if (type === 'minor') return `${major}.${minor + 1}.0`;
  if (type === 'patch') return `${major}.${minor}.${patch + 1}`;
  throw new Error(`Unknown bump type: ${type}`);
}

function parseArgs() {
  const nextIdx = process.argv.indexOf('--next');
  if (nextIdx === -1) return { version: readVersion() };
  const bump = process.argv[nextIdx + 1];
  if (!bump || !['patch', 'minor', 'major'].includes(bump)) {
    console.error('[check-release-docs] Usage: --next patch|minor|major');
    process.exit(1);
  }
  return { version: bumpVersion(readVersion(), bump) };
}

function hasReleaseNote(version, releaseNotesSrc) {
  return (
    releaseNotesSrc.includes(`version: '${version}'`)
    || releaseNotesSrc.includes(`version: "${version}"`)
  );
}

function hasChangelogSection(version, changelogSrc) {
  return changelogSrc.includes(`## v${version}`);
}

function fail(version, missing) {
  console.error(`[check-release-docs] Release v${version} is missing:`);
  for (const item of missing) console.error(`  - ${item}`);
  console.error('');
  console.error('Update before releasing:');
  console.error('  - src/shared/release-notes.ts  (RELEASE_NOTES entry)');
  console.error('  - CHANGELOG.md                 (## vX.Y.Z section)');
  console.error('');
  console.error('See .cursor/skills/hulldown-release-notes/SKILL.md');
  process.exit(1);
}

const { version } = parseArgs();
const releaseNotesSrc = fs.readFileSync(path.join(repoRoot, 'src/shared/release-notes.ts'), 'utf8');
const changelogSrc = fs.readFileSync(path.join(repoRoot, 'CHANGELOG.md'), 'utf8');

const missing = [];
if (!hasReleaseNote(version, releaseNotesSrc)) {
  missing.push(`What's new entry in src/shared/release-notes.ts for ${version}`);
}
if (!hasChangelogSection(version, changelogSrc)) {
  missing.push(`CHANGELOG.md section "## v${version}"`);
}

if (missing.length > 0) fail(version, missing);

console.log(`[check-release-docs] OK — v${version} documented in release-notes.ts and CHANGELOG.md`);
