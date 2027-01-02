/**
 * Check the release entries, local documentation links and README screenshots.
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

// Check the local inline links and ATX headings used in the guides without a full Git checkout.
function checkGuides() {
  const issues = [];
  const headings = new Map();
  const screenshots = new Set(['session.png', 'timeline.png', 'economy.png']);
  const guides = ['README.md', 'AGENTS.md', ...fs.globSync('docs/**/*.md', { cwd: repoRoot })];
  for (const guide of guides) {
    const file = path.join(repoRoot, guide);
    const source = fs.readFileSync(file, 'utf8').replace(/^```[^]*?^```/gm, '');
    for (const [, image, label, url] of source.matchAll(/(!?)\[([^\]\n]*)\]\(([^)\s]+)\)/g)) {
      if (/^[a-z]+:|^\/\//i.test(url)) continue;
      const [to, anchor] = url.split('#');
      const target = to ? path.resolve(path.dirname(file), to) : file;
      if (!target.startsWith(repoRoot + path.sep) || !fs.existsSync(target)) {
        issues.push(`${guide} has a broken link to ${url}`);
        continue;
      }
      if (anchor && target.endsWith('.md')) {
        if (!headings.has(target)) {
          const titles = fs.readFileSync(target, 'utf8').matchAll(/^#+ (.+)$/gm);
          headings.set(target, new Set(Array.from(titles, ([, title]) =>
            title.toLowerCase().replace(/[^\p{L}\d _-]/gu, '').replaceAll(' ', '-'))));
        }
        if (!headings.get(target).has(anchor)) issues.push(`${guide} has a broken section link to ${url}`);
      }
      if (image && guide === 'README.md' && to.startsWith('docs/images/')) {
        if (!label.trim()) issues.push(`${url} needs alternative text`);
        if (to.endsWith('.png')) {
          const png = fs.readFileSync(target);
          if (png.length < 45 || png.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
              png.toString('ascii', png.length - 8, png.length - 4) !== 'IEND') {
            issues.push(`${url} needs a complete PNG file`);
          }
        }
        screenshots.delete(to.slice('docs/images/'.length));
      }
    }
  }
  for (const name of screenshots) issues.push(`README.md needs the screenshot docs/images/${name}`);
  if (issues.length) {
    console.error(issues.join('\n'));
    console.error('See Documentation and screenshots in docs/development.md');
    process.exit(1);
  }
}

function fail(version, missing) {
  console.error(`[check-release-docs] Release v${version} is missing:`);
  for (const item of missing) console.error(`  - ${item}`);
  console.error('');
  console.error('Update before releasing:');
  console.error('  - src/shared/release-notes.ts  (RELEASE_NOTES entry)');
  console.error('  - CHANGELOG.md                 (## vX.Y.Z section)');
  console.error('');
  console.error('See the Releases section in docs/development.md');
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

checkGuides();
console.log(`[check-release-docs] OK — v${version} release entries, local links and README image references`);
