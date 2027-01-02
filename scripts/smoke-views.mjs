// Serialized into the packaged renderer by smoke-desktop. Use only visible
// controls and DOM events, so the test stays independent of Vue internals.
export async function checkViews(folder, mode, fromBaseline) {
  const find = selector => document.querySelector(selector);
  async function wait(label, condition) {
    const until = Date.now() + 8000;
    do {
      if (condition()) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    } while (Date.now() < until);
    throw new Error(`Timed out waiting for ${label} on ${location.hash}`);
  }
  async function click(selector) {
    await wait(selector, () => find(selector)?.getClientRects().length && !find(selector).disabled);
    find(selector).click();
  }
  if (mode === 'fresh') {
    const submit = 'form button[type="submit"]';
    await wait('setup', () => find('form #path'));
    await click('form button.action:last-child');
    await wait('diagnostics before account setup', () => find('dialog[open] #diagnostics button.primary'));
    await click('dialog[open] button[aria-label="Close"]');
    for (const path of [folder + '/missing', folder + '/empty', folder]) {
      const input = find('form #path');
      input.value = path;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await click(submit);
      if (path.endsWith('/empty')) {
        await wait('empty folder', () => find('form')?.innerText.includes('This folder has no replays'));
        await click('form .tools.mb-4 button[type="button"]');
      } else if (path !== folder) await wait('invalid folder feedback', () => find('form [role="alert"]'));
    }
    await wait('detected player', () => find('form')?.innerText.includes('TestPlayer · EU'));
    await click(submit);
  } else if (mode === 'upgrade') {
    await click('[aria-labelledby="whats-new-title"] button[aria-label="Close dialog"]');
    await wait('release notes dismissed', () => !find('#whats-new-title'));
  }

  const log = '[aria-label="Battle log"]';
  const imported = () => {
    const rows = document.querySelectorAll(log + ' tbody tr');
    return rows.length === 1 && rows[0].innerText.includes('Mines')
      && [...rows[0].cells].some(cell => cell.innerText.replace(/\D/g, '') === '2345');
  };
  if (mode === 'restart') {
    // Both setup and upgrade leave the log in the replay library.
    const period = 'select[aria-label="Period"]';
    await wait('restored replay library and saved damage', () => find(period)?.value === 'library' && imported());
    if (!fromBaseline) {
      find(period).value = 'last';
      find(period).dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
  if (fromBaseline) {
    // Schema 3 has no confirmed bonus type. With no replay, only the library
    // can show this battle. Never infer Random from the old gameplay label.
    if (mode !== 'restart') await click('section.empty button.primary');
    await wait('migrated history', imported);
    if (find(log + ' button.coach') || find('#whats-new-title')) throw new Error('Unexpected Coach or repeated release notes');
    await click(log + ' button.stats');
    await wait('migrated statistics', () => find('[data-battle-report] .battle-stats')?.innerText.includes('2,345'));
    await click('[data-battle-report] button.back');
    await wait('migrated statistics closed', () => !find('[data-battle-report]'));
    return 'saved history in the library, unknown mode, original damage';
  }
  await wait('single battle card with saved damage', () =>
    find(log + '.single')?.innerText.includes('Mines') && find(log + ' .figures')?.innerText.includes('2,345'));
  const tankCard = '[aria-label="Session tanks"] button.vehicle';
  await wait('session tank, nation and damage without game images', () =>
    find(tankCard + ' .flag')?.title === 'USA' && !find(tankCard + ' .flag img')
      && find(tankCard + ' .averages')?.innerText.includes('2,345') && find(tankCard + ' .wnx-value'));
  const originalCard = find(tankCard);
  originalCard.focus({ preventScroll: true });
  await click(tankCard);
  await wait('filter by session tank', () => find(tankCard)?.getAttribute('aria-pressed') === 'true'
    && find('main .page[aria-busy="false"]'));
  if (find(tankCard) !== originalCard || document.activeElement !== originalCard)
    throw new Error('Changing the tank filter replaced the card or lost keyboard focus');
  await click(tankCard);
  await wait('clear session tank filter', () => find(tankCard)?.getAttribute('aria-pressed') === 'false');
  const tankFilter = find('.filters select.tank-select');
  await wait('vehicle picker and mastery badge without game packages', () =>
    tankFilter?.querySelector('option .thumbnail') && find(log + '.single .mastery-badge[aria-label="Ace Tanker"]'));
  tankFilter.selectedIndex = 1;
  tankFilter.dispatchEvent(new Event('change'));
  await wait('filter by tank picker', () => find(tankCard)?.getAttribute('aria-pressed') === 'true'
    && find('.filters select.tank-select button .thumbnail'));
  await click(tankCard);
  await wait('clear tank picker', () => find('.filters select.tank-select')?.selectedIndex === 0);
  const range = find('.filters select[aria-label="Period"]');
  range.value = 'all';
  range.dispatchEvent(new Event('change'));
  await wait('all random tank strip', () => find('main h2')?.textContent === 'Battle overview'
    && find('[aria-label="Tanks in this period"] .vehicle .averages')?.innerText.includes('2,345'));
  range.value = 'last';
  range.dispatchEvent(new Event('change'));
  await wait('session strip restored', () => find(tankCard));
  await click('.sample .coach-rule');
  await wait('coach guidance for a single battle', () => {
    const text = find('dialog[open] .coach-availability')?.innerText;
    return text?.includes('Do I have to stay until the end?') && text.includes('replay') && text.includes('garage');
  });
  await click('dialog[open] button[aria-label="Close"]');
  await wait('guidance closed', () => !find('dialog[open]'));
  if (!find(log).innerText.includes('5:00 / 5:00')) throw new Error('Missing survival or battle time');
  const statistics = '[data-battle-report] .battle-stats';
  const coaching = '[data-battle-report] .coach-report';
  await click(log + ' button.stats');
  await wait('statistics and per-opponent damage', () =>
    find(statistics)?.innerText.includes('2,345') &&
    find('[data-battle-report] .context details[open] table')?.innerText.includes('1,400'));
  const wnx = find(statistics + ' .wnx-value')?.innerText;
  if (!wnx || !/^\d+$/.test(wnx)) throw new Error('Missing WNX in the battle statistics');
  if (find(coaching) || find('[data-battle-report] .map-status')) throw new Error('Statistics opened the coach');
  await click('[data-battle-report] header .tabs button:nth-child(2)');
  await wait('switch to coach', () => find(coaching) && !find(statistics));
  await click('[data-battle-report] header .tabs button:nth-child(3)');
  await wait('timeline explains missing recording', () =>
    find('[data-battle-report].timeline .map-status')?.innerText.includes('The original replay file is needed') && !find(coaching));
  await click('[data-battle-report] header .tabs button:first-child');
  await wait('switch back to statistics', () => find(statistics) && !find(coaching));
  await click('[data-battle-report] button.back');
  await wait('statistics closed', () => !find('[data-battle-report]'));
  await click(log + ' button.coach');
  await wait('battle details', () => find('[data-battle-report]')?.innerText.includes('Mines'));
  await click(coaching + ' .comparisons summary');
  await wait('coach using the imported damage and assistance', () =>
    find('[data-battle-report]')?.innerText.includes('Damage and assistance totalled 2,515.'));
  await wait('replay coaching and kills', () => {
    const text = find('[data-battle-report]').innerText;
    return text.includes('Unseen opponents took 900') && text.includes('If an unseen enemy hits you')
      && text.includes('You destroyed Demo 16') && text.includes('2:50');
  });
  await wait('map worker handling a report without a recording', () =>
    find('[data-battle-report] .map-status')?.innerText.includes('The original replay file is needed'));
  await click('[data-battle-report] .context summary');
  await wait('damage by opponent', () => find('[data-battle-report] .context table')?.innerText.includes('1,400'));
  await click('[data-battle-report] button.back');
  await wait('battle page closed', () => !find('[data-battle-report]'));
  if (mode === 'restart') return 'session and replay coaching restored without original file';
  await click(log + ' a[href="#/?period=library"]');
  await wait('replay library', () => find('main h2')?.textContent.includes('Replay library') && imported());
  if (find('.strip .vehicle') || !find(log + ' .tank .thumbnail')) throw new Error('Unexpected library tank layout');

  async function visit(path, heading) {
    await click(`a[href="#${path}"]`);
    await wait(path, () => location.hash === '#' + path && find('main h2')?.textContent.trim() === heading);
  }
  await visit('/tanks', 'Tanks');
  async function openGuide(picker, name) {
    const input = find(picker + ' input');
    input.value = name;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await click(picker + ' [role="option"]');
  }
  await openGuide('.field-picker', 'belier');
  await wait('offline field guide', () => location.hash === '#/tanks/70209?tab=fm'
    && document.querySelectorAll('.field-guide .pair button[aria-pressed=true]').length === 5);
  if (!find('.detail .identity')?.textContent.includes('Tier X')) throw new Error('Missing Roman vehicle tier');
  const lastPair = '.field-guide .pair:last-child button';
  await click(lastPair + ':last-child');
  await wait('alternative field modification', () => find(lastPair + ':last-child').getAttribute('aria-pressed') === 'true'
    && find('.field-guide .group:last-child dd')?.textContent === '-2 km/h');
  await click(lastPair + ':last-child');
  await wait('skip a pair', () => document.querySelectorAll('.field-guide .group').length === 4);
  await click('.detail .tabs button:nth-child(3)');
  await wait('equipment for the same tank', () => find('.guide') && !find('.field-guide'));
  await click('.detail .tabs button:nth-child(4)');
  await wait('field preview survives a tab change', () => document.querySelectorAll('.field-guide .group').length === 4
    && !find(lastPair + '[aria-pressed=true]'));
  await click('.field-guide .legend button');
  await wait('restore field modifications', () => find(lastPair)?.getAttribute('aria-pressed') === 'true');
  await visit('/tanks', 'Tanks');
  await openGuide('.guide-picker', 'belier');
  await wait('offline role suggestions', () => location.hash === '#/tanks/70209?tab=setup'
    && document.querySelectorAll('.guide li').length === 6 && document.querySelectorAll('.guide .bonus').length === 2
    && find('.guide')?.textContent.includes('Role suggestions') && document.querySelectorAll('.guide .sample').length === 2
    && find('.guide .review')?.textContent.includes('Tomato.gg'));
  await visit('/tanks', 'Tanks');
  await openGuide('.guide-picker', 'is-7');
  await wait('offline equipment and crew guide', () => location.hash === '#/tanks/7169?tab=setup'
    && document.querySelectorAll('.guide .sample').length === 2 && find('.guide .matrix .bonus'));
  await visit('/tanks', 'Tanks');
  await visit('/compare', 'Compare WG careers');
  await visit('/analytics', 'Trends');
  await visit('/economy', 'Economy');
  const period = find('.economy select.period');
  period.selectedIndex = period.options.length - 1;
  period.dispatchEvent(new Event('change'));
  await wait('economy timeline', () => find('.economy .plot'));
  if (mode === 'fresh') {
    await wait('net credits', () => find('.balance strong')?.textContent === '+34,500');
    await wait('base Premium bonus', () => find('.premium .positive')?.textContent === '+10,000');
    const chartValue = () => find('.economy .plot')?.getAttribute('aria-valuetext');
    await wait('cumulative earnings', () => chartValue()?.includes('Cumulative net +34,500'));
    await click('.economy .history .tabs button:last-child');
    await wait('income and expenses', () => chartValue()?.includes('Gross 40,000 · Expenses 5,500'));
    const vehicle = find('.economy .filters select');
    vehicle.selectedIndex = 1;
    vehicle.dispatchEvent(new Event('change'));
    await wait('filtered battle day', () => find('.economy .daily a.day')?.href.includes('tank='));
  }
  await click('.economy .tips button');
  await wait('vehicle below the default minimum', () => find('.economy .unranked a'));
  const minimum = find('.economy .ranking-minimum');
  if (minimum?.value !== '5') throw new Error('Unexpected default ranking minimum');
  minimum.value = '1';
  minimum.dispatchEvent(new Event('change'));
  await wait('hourly vehicle ranking', () => find('.economy tbody:not(.unranked) a'));
  await click('.economy .page-head button:nth-child(3)');
  await wait('cost breakdown', () => find('.economy .donut'));
  if (mode === 'fresh') {
    await wait('combined costs', () => find('.expenses td[data-label="Ammunition and consumables"]')?.textContent === '3,500');
    await click('.economy .cost-details input');
    for (const [label, expected] of [
      ['Total expenses', '5,500'], ['Avg. per battle', '5,500'],
      ['Repairs', '2,000'], ['Ammunition', '3,000'], ['Consumables', '500'],
    ]) {
      await wait(label, () => find(`.economy .expenses tbody td[data-label="${label}"]`)?.textContent === expected);
    }
    await click('.economy .page-head button:nth-child(4)');
    await wait('optional history', () => find('.ledger .intro a') && !find('.ledger .intro button'));
    await click('.economy .page-head button:last-child');
    await wait('credit goal editor', () => find('.goals input[name=balance]'));
    for (const [name, value] of [['balance', '15 000'], ['goalName', 'Test vehicle'], ['target', '60000']]) {
      const field = find('.goals input[name=' + name + ']');
      field.value = value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await click('.goals button[type=submit]');
    await wait('saved goal', () => find('.goals .credit-progress')?.innerText.includes('Test vehicle'));
    await visit('/monitor', 'Monitor · Last session');
    await wait('Monitor savings', () => find('.monitor-view .credit-link')?.innerText.includes('25.0%'));
    await click('.monitor-view .credit-link');
    await wait('return to credit goals', () => find('.goals .credit-progress'));
    await click('.goals .pin');
    await wait('unpin credit goal', () => find('.goals .pin')?.getAttribute('aria-pressed') === 'false');
  }
  await visit('/coach', 'Coach');
  const lab = [...document.querySelectorAll('[aria-label="Coach tools"] button')]
    .find(button => button.textContent.includes('WN8 / WNX lab'));
  if (!lab) throw new Error('Missing WN8 / WNX lab button');
  lab.click();
  await wait('lab', () => find('[aria-label="WN8 / WNX lab"] [aria-label="Sample period"]'));
  await click('[aria-label="WN8 / WNX lab"] [aria-label="Rating"] button:last-child');
  const currentWnx = () => find('.lab .scores > div:first-child b')?.innerText.replaceAll(',', '');
  await wait('WNX simulation', () => find('[aria-label="Target WNX"]') && /^\d+$/.test(currentWnx()));
  const labWnx = currentWnx();
  await visit('/monitor', 'Monitor · Last session');
  await click('summary[aria-label="Player and settings"]');
  for (const [value, map] of [['pl', 'Kopalnie'], ['en', 'Mines']]) {
    const picker = find('header details[open] select:has(option[lang="pl"])');
    picker.value = value;
    picker.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(map, () => find('.spotlight.monitor')?.innerText.includes(map));
  }
  await click('header details[open] summary');
  // Public sync can replace the bundled WNX table between opening the
  // statistics and the lab. Read the same battle again from a fresh session.
  if (labWnx !== wnx) {
    await click('.spotlight.monitor button.btn');
    await click('[data-battle-report] header .tabs button:first-child');
    await wait('refreshed WNX in battle statistics', () => find(statistics + ' .wnx-value'));
    const refreshedWnx = find(statistics + ' .wnx-value').innerText;
    if (labWnx !== refreshedWnx) throw new Error(`WNX mismatch: lab ${labWnx}, battle ${refreshedWnx} (initially ${wnx})`);
    await click('[data-battle-report] button.back');
    await wait('statistics closed', () => !find('[data-battle-report]'));
  }
  await click('header a[href*="/coach"]');
  await wait('return to lab', () => find('[aria-label="WN8 / WNX lab"]'));
  await click('summary[aria-label="Player and settings"]');
  await click('details[open] a[href="#/settings"]');
  await wait('profile folder', () => find('[aria-label="Replay folder"]')?.value === folder);
  await wait('optional WG sign-in', () => find('.wg-link')?.innerText.includes('Wargaming account'));
  if (find('.wg-link a') || find('.wg-wallet')) throw new Error('Unexpected WG session in clean profile');
  const language = find('main select:has(option[lang="pl"])');
  for (const [value, heading] of [['pl', 'Ustawienia'], ['en', 'Settings']]) {
    language.value = value;
    language.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(heading, () => document.documentElement.lang === value && find('main h2')?.textContent === heading);
  }
  return 'languages, setup, recovery from missing folder, session, details, library, tanks, compare, trends, economy, lab, monitor, settings';
}

// Called twice on an isolated restart, before and after the late result arrives.
export async function checkSessionScan(partial, fromBaseline) {
  const find = selector => document.querySelector(selector);
  const rows = () => [...document.querySelectorAll('main .scroll tbody tr')];
  async function wait(label, condition) {
    const until = Date.now() + 8000;
    while (!condition()) {
      if (Date.now() >= until) throw new Error('Timed out waiting for ' + label);
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }
  if (find('#whats-new-title')) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await wait('release notes closed', () => !find('#whats-new-title'));
  }
  const scanButton = partial ? 'header .scan:enabled' : '.coach-recovery button:enabled';
  await wait('scan button', () => find(scanButton));
  find(scanButton).click();
  const lake = () => rows().find(r => r.innerText.includes('Lakeville'));
  await wait('updated Lakeville row', () => rows().length === 2 &&
    lake()?.querySelector(partial ? 'button.coach-help' : 'button.coach:enabled'));
  if (partial) {
    if (lake().querySelector('button.coach')) throw new Error('Coach available before full report');
    const tip = find('.coach-recovery');
    const bounds = tip?.getBoundingClientRect();
    if (!tip?.innerText.includes('WoT garage') || !bounds?.height || bounds.top < 0 || bounds.bottom > innerHeight || bounds.right > innerWidth)
      throw new Error('Garage instructions and scan action must be visible before opening a battle');
    lake().querySelector('button.coach-help').click();
    await wait('coach reason for this battle', () => {
      const help = find('dialog[open] .coach-availability');
      return help?.innerText.includes('Lakeville') && help.innerText.includes('WoT garage')
        && help.innerText.includes('Scan replays') && !find('.coach-report');
    });
    find('dialog[open] button[aria-label="Close"]').click();
    await wait('coach reason closed', () => !find('dialog[open]'));
    if (fromBaseline) return;
    // The full-report filter reduces this session from two starts to one.
    // The selection controls must stay under the pointer in both layouts.
    const controls = () => ['.strip', '.filters'].map(selector => find(selector).getBoundingClientRect().top);
    const before = controls();
    function checkPositions() {
      if (controls().some((top, index) => Math.abs(top - before[index]) > 1))
        throw new Error('Session controls moved between the summary and single battle');
    }
    find('.sample .tabs button:last-child').click();
    await wait('single full report', () => find('.single')?.innerText.includes('Mines'));
    checkPositions();
    if (find('.coach-recovery')) throw new Error('Garage instructions shown for full reports only');
    find('.sample .tabs button:first-child').click();
    await wait('all results', () => rows().length === 2);
    checkPositions();
    return;
  }
  if (find('.coach-recovery')) throw new Error('Stale garage instructions after receiving the full report');
  lake().querySelector('button.coach').click();
  await wait('Lakeville analysis', () => find('[data-battle-report] h2')?.textContent.includes('Lakeville') &&
    find('[data-battle-report] .coach-report')?.innerText.includes('You destroyed Demo 16'));
  find('[data-battle-report] button.back').click();
  await wait('return focus to Lakeville coach', () => !find('[data-battle-report]') &&
    document.activeElement === lake()?.querySelector('button.coach'));
  if (fromBaseline) return;
  find('th[data-field="wnx"] button').click();
  await wait('WNX sort', () => find('th[data-field="wnx"][aria-sort="descending"]') && find('main [aria-busy="false"]'));
  if (!find('.plot')) find('.controls button[aria-expanded="false"]').click();
  await wait('two chart bars', () => document.querySelectorAll('.plot button').length === 2);
  const [first, second] = document.querySelectorAll('.plot button');
  first.focus();
  second.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, movementX: 1 }));
  if (document.activeElement !== first) throw new Error('Hover moved keyboard selection');
  const previewMatches = map => find('.chart .preview')?.innerText.includes(map)
    && find('[aria-label="Battle log"] tr.related')?.innerText.includes(map);
  await wait('chart preview and battle row follow keyboard focus', () => previewMatches('Mines'));
  first.click();
  await wait('selected report', () => find('[data-battle-report] h2')?.textContent.includes('Mines'));
  find('[data-battle-report] button.back').click();
  await wait('return to the selected bar', () => !find('[data-battle-report]') && document.activeElement === first);
  first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  await wait('navigate from the restored bar', () => document.activeElement === second);
  await wait('preview and log select the next battle', () => previewMatches('Lakeville'));
  second.click();
  await wait('upgraded report', () => find('[data-battle-report] h2')?.textContent.includes('Lakeville'));
  find('[data-battle-report] button.back').click();
}

// A synthetic WoT file tests discovery and matching, not which game action writes it.
export async function checkGarage(available) {
  const find = selector => document.querySelector(selector);
  const row = () => [...document.querySelectorAll('main .scroll tbody tr')].find(r => r.innerText.includes('Steppes'));
  async function wait(label, condition) {
    const until = Date.now() + 10000;
    while (!condition()) {
      if (Date.now() >= until) throw new Error('Timed out waiting for ' + label);
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }
  if (!available) {
    await wait('scan', () => !find('[data-battle-report], dialog[open]') && find('header .scan:enabled'));
    find('header .scan').click();
    await wait('pending battle', () => row()?.querySelector('button.coach-help'));
    row().querySelector('button.coach-help').click();
    await wait('scan in Coach help', () => find('dialog[open] .coach-availability button:enabled'));
    if (find('.coach-report') || row().querySelector('button.coach')) throw new Error('Premature coaching');
    return;
  }
  const help = 'dialog[open] .coach-availability';
  find(help + ' button:enabled').click();
  await wait('full result in the open dialog and log', () =>
    find(help + ' button.primary') && row()?.querySelector('button.coach') && row().innerText.includes('1,200'));
  find(help + ' button.primary').click();
  await wait('individual Coach analysis', () => find('[data-battle-report] h2')?.innerText.includes('T7 · Steppes') &&
    find('[data-battle-report] .coach-report') && find('[data-battle-report] .map-status')?.innerText.includes('The report lacks a reliable survival time'));
}
