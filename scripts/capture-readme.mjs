// Maintainer preview only. See docs/development.md for the fictional website fixtures.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';

const root = resolve(import.meta.dirname, '..');
const site = resolve(process.env.HULLDOWN_SITE || join(root, '../hulldown-site'));
const check = process.argv.includes('--check');
const output = resolve(process.env.SCREENSHOT_DIR || join(root, 'docs/images'));
assert(process.env.WOT_DIR, 'Set WOT_DIR to the game installation containing res/packages');
process.env.HULLDOWN_SOURCE = root;
const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const load = require('jiti').createJiti(import.meta.url, { fsCache: false });
const { setupDemo } = await import(pathToFileURL(join(site, 'scripts/demo.mjs')));
const { redshireDemo } = await import(pathToFileURL(join(site, 'scripts/map-demo.mjs')));
await import(pathToFileURL(join(site, 'js/sample.js')));
const demo = redshireDemo(resolve(process.env.WOT_DIR));
const dir = resolve(process.env.WOT_DIR, 'replays');
const presentation = load('../src/main/services/tank-presentation.ts').readTankPresentation(dir);
// The website assigns sequential IDs to its fictional garage.
const keys = [
  'germany-G89_Leopard1', 'germany-G73_E50_Ausf_M', 'ussr-R45_IS-7', 'ussr-R132_VNII_100LT',
  'italy-It13_Progetto_M35_mod_46', 'usa-A11_T29', 'france-F17_AMX_13_90', 'uk-GB32_Tortoise',
  'uk-GB24_Centurion_Mk3', 'ussr-R20_T-44', 'germany-G42_Maus', 'germany-G16_PzVIB_Tiger_II',
];
presentation.vehicles = keys.map((key, index) => {
  const model = presentation.vehicles.find(v => v.key === key);
  assert(model, 'Missing vehicle ' + key);
  return { ...model, tankId: index + 1 };
});
const thumbnails = load('../src/main/services/game-icons.ts').readTankThumbnails(dir, keys);

function extendDemo({ presentation, thumbnails, version, debrief }) {
  const api = window.api;
  const { getPlayerInfo, getSessionReview } = api;
  const model = id => presentation.vehicles[id - 1];
  api.getAppVersion = async () => version;
  api.getTankPresentation = async () => presentation;
  api.getTankThumbnails = async () => thumbnails;
  api.getPlayerInfo = async () => ({ ...await getPlayerInfo(), region: 'EU', wtr: 7650, personalRating: 8235 });
  for (const method of ['getEconomy', 'creditGoals']) {
    const read = api[method];
    api[method] = async (...args) => {
      const data = structuredClone(await read(...args));
      for (const tank of data.vehicles) tank.key = model(tank.tankId).key;
      return data;
    };
  }
  api.getLocalBattleDebrief = async () => debrief;
  api.getSessionReview = async query => {
    const review = structuredClone(await getSessionReview(query));
    const keys = new Map(review.chart.map(b => [b.tankName, model(b.tankId).key]));
    for (const b of review.chart) b.tankKey = keys.get(b.tankName);
    for (const item of [...review.comparisons, ...review.insights]) item.key = keys.get(item.name);
    review.totalXp = review.chart.reduce((sum, b) => sum + b.xp, 0);
    review.markedTanks = new Set(review.chart.filter(b => b.marksOnGun).map(b => b.tankId)).size;
    review.sessionTanks = await Promise.all(review.tanks.map(async tank => {
      const { combined, chart } = await getSessionReview({ tankKey: tank.key });
      const { tankId, tankType, playedAt } = chart.at(-1);
      tank.key = model(tankId).key;
      return { ...tank, ...combined, tankId, type: tankType, tier: model(tankId).tier,
        lastPlayed: playedAt, bestMastery: Math.max(...chart.map(b => b.markOfMastery)), wnxEstimated: false };
    }));
    review.sessionTanks.sort((a, b) => b.lastPlayed - a.lastPlayed);
    return review;
  };
}

// Build in memory to avoid stale packages and keep Electron and the real profile out of the capture.
const { output: files } = await build({ root, configFile: join(root, 'vite.renderer.config.mts'),
  logLevel: 'error', build: { write: false } });
const assets = new Map(files.map(file => ['/' + file.fileName, file.type === 'chunk' ? file.code : file.source]));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 1260 }, locale: 'en-US',
    timezoneId: 'Europe/Warsaw', colorScheme: 'dark', serviceWorkers: 'block' });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.stack));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.route('**/*', route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin === 'https://renderer.invalid' && assets.has(pathname)) {
      const body = assets.get(pathname);
      const type = { html: 'text/html', js: 'text/javascript', css: 'text/css' }[pathname.split('.').pop()];
      return route.fulfill({ body: typeof body === 'string' ? body : Buffer.from(body), contentType: type });
    }
    errors.push('Request outside the renderer bundle');
    return route.abort();
  });
  const fixtures = { session: globalThis.sampleSession, lang: 'en', icons: {} };
  const extras = { presentation, thumbnails, version: require('../package.json').version, debrief: demo.reports.en };
  await page.clock.setFixedTime(new Date('2026-03-19T20:00:00Z'));
  await page.addInitScript({ content: `if (location.origin === 'https://renderer.invalid') {
    (${setupDemo})(${JSON.stringify(fixtures)});
    (${extendDemo})(${JSON.stringify(extras)});
  }` });
  const main = page.locator('main');
  const shots = new Map();
  async function capture(name, end) {
    await page.mouse.move(1, 1);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => Promise.all([...document.images].map(img => img.decode())));
    const invalid = await page.evaluate(() => /NaN|undefined|Invalid Date/.test(document.body.innerText) ||
      document.querySelector('[role="alert"], .error-line') !== null ||
      [...document.images].some(img => !img.naturalWidth));
    assert(!invalid && !errors.length, [name, ...errors, await main.innerText()].join('\n'));
    const clip = { x: 0, y: 0, ...page.viewportSize() };
    if (end) {
      const box = await end.boundingBox();
      clip.height = Math.ceil(box.y + box.height) + 10;
      assert(clip.height <= page.viewportSize().height, 'Check framing of ' + name);
    }
    shots.set(name, await page.screenshot({ animations: 'disabled', clip }));
    console.log('Captured', name, clip);
  }

  try {
    await page.goto('https://renderer.invalid/index.html#/');
    await main.getByText('2,146').first().waitFor();
    const cards = main.locator('.strip .vehicle');
    await cards.nth(3).waitFor();
    assert.equal(await cards.count(), 4, 'Check the sample garage');
    for (const card of await cards.all()) {
      await card.locator('.model img:not(.contour)').waitFor();
      await card.locator('.flag.backdrop img').waitFor();
    }
    await main.locator('section.chart .thumbnail img').waitFor();
    await capture('session', main.locator('section.chart'));
    await page.evaluate(({ map, rgba, zoom }) => {
      map.background = Uint8Array.from(atob(rgba), c => c.charCodeAt(0));
      if (zoom) map.zoomBackground = Uint8Array.from(atob(zoom), c => c.charCodeAt(0));
      window.api.getBattleMap = async () => map;
    }, { map: demo.map, rgba: demo.rgba, zoom: demo.zoom });
    await main.locator('button.coach').first().click();
    const report = main.locator('[data-battle-report]');
    await report.locator('header .thumbnail img:not(.contour)').first().waitFor();
    await report.getByRole('button', { name: 'Battle timeline', exact: true }).click();
    const timeline = report.locator('.playback');
    await timeline.getByRole('slider').fill('221');
    await timeline.locator('.enemies button').filter({ hasText: 'E 50 M' }).click();
    await timeline.locator('.marker.focused .gun-direction').waitFor();
    const field = timeline.locator('.field-map');
    const box = await field.boundingBox();
    await page.mouse.move(box.x + box.width * .6, box.y + box.height * .38);
    await page.mouse.wheel(0, -300);
    await field.locator('svg.pannable').waitFor();
    await capture('timeline', timeline.locator('.moments button:nth-child(4)'));
    await page.setViewportSize({ width: 1360, height: 1100 });
    await page.goto('about:blank');
    await page.goto('https://renderer.invalid/index.html#/economy');
    await main.getByText('WG wallet').first().waitFor();
    await main.locator('.session-plan .thumbnail img').first().waitFor();
    await capture('economy');
  } catch (error) {
    console.error(errors, (await page.locator('body').innerText()).slice(0, 1000));
    throw error;
  }
  if (!check) await mkdir(output, { recursive: true });
  for (const [name, png] of shots) {
    const file = join(output, name + '.png');
    if (!check) await writeFile(file, png);
    else if (!png.equals(await readFile(file))) {
      console.error('Screenshot differs. Review the image and README caption for', name);
      process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
}
