import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync, statSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { writeFile, rename, unlink, link } from 'node:fs/promises';
import { join } from 'node:path';
import { release } from 'node:os';
import { randomUUID } from 'node:crypto';
import {
  areas,
  outcomes,
  type Area,
  type DiagnosticCommand,
  type DiagnosticStatus,
  type Outcome,
} from '../../shared/diagnostics';
import { clean, failureFields, policy, reason, type Fields } from './diagnostic-policy';
import { wgConfiguration } from './wg-mode';

declare const __HULLDOWN_BUILD__: string;
const build = typeof __HULLDOWN_BUILD__ === 'string' ? __HULLDOWN_BUILD__ : 'test';
const week = 7 * 86400000;
const limit = 1800;
const context = new AsyncLocalStorage<{ op: number; epoch: number; scan: number }>();
export interface Entry {
  at: number;
  last: number;
  times: number;
  run: number;
  op: number;
  area: Area;
  code: string;
  result: Outcome;
  data: Fields;
}
const isProblem = (e: Entry) => ['error', 'warn', 'timeout'].includes(e.result);
const validInt = (n: unknown) => Number.isSafeInteger(n) && Number(n) >= 0;
const validCode = (code: string) =>
  typeof code === 'string' && (/^[a-z][a-z0-9-]{0,47}$/.test(code) || Object.hasOwn(policy, code));
const stamp = (t: number) => (t ? new Date(t).toISOString() : '—');
const defaults = () => ({ enabled: true, area: 'all' as Area, until: 0, next: false });
const gaps = () => ({ skipped: 0, lost: 0, grouped: 0, rotated: 0, corrupt: 0, overflow: 0 });
let instance: Journal | undefined;

export function diagnostics() {
  return instance;
}
export function startDiagnostics(root: string, version: string, mode: string) {
  instance = new Journal(root, version, mode);
  return instance;
}
export function diag(area: Area, code: string, result: Outcome = 'ok', fields: Fields = {}) {
  instance?.record(area, code, result, fields);
}
export function currentOperation() {
  return context.getStore()?.op;
}
export function battleLabel(stableKey: string) {
  return instance?.label(stableKey) ?? 0;
}

export async function trace<T>(channel: keyof typeof policy, fn: (operation: number) => T | Promise<T>, slowMs = 15000) {
  const log = instance;
  const area = policy[channel];
  if (!log || !area || !log.settings.enabled) return fn(0);
  const op = ++log.lastOp;
  const scan = channel === 'replays:scan' ? ++log.scan : 0;
  const started = Date.now();
  return context.run({ op, epoch: log.epoch, scan }, async () => {
    if (channel !== 'player:detect-all') log.significant = op;
    log.record(area, channel, 'start');
    const timer = setTimeout(
      () => log.record(area, 'slow-operation', 'timeout', { durationMs: Date.now() - started }),
      slowMs,
    );
    timer.unref();
    try {
      const value = await fn(op);
      const count = Array.isArray(value) ? value.length : undefined;
      log.record(area, 'ipc-result', 'detail', { available: value != null, count, durationMs: Date.now() - started });
      log.record(area, channel, value === null || count === 0 ? 'empty' : 'ok', {
        count,
        durationMs: Date.now() - started,
      });
      return value;
    } catch (error) {
      log.record(area, 'failure-' + reason(error).toLowerCase().replaceAll('_', '-'), 'error', failureFields(error));
      log.record(area, channel, 'error', { durationMs: Date.now() - started });
      throw error;
    } finally {
      clearTimeout(timer);
    }
  });
}

// Atomic snapshots keep a corrupt tail from invalidating earlier records. One writer,
// at most one dirty buffer behind it. No filesystem work in the scan's hot path.
export class Journal {
  settings = defaults();
  lastOp = 0;
  significant = 0;
  scan = 0;
  epoch = 0;
  private lines: Entry[] = [];
  private labels = new Map<string, number>();
  private counts = gaps();
  private run = 1;
  private written = 0;
  private failure = '';
  private stateFailure = '';
  private history: string;
  private state: string;
  private timer?: NodeJS.Timeout;
  private writing?: Promise<void>;
  private dirty = false;
  private burst = 0;
  private second = 0;
  private protectUntil = 0;
  private pinned = new Set<Entry>();
  private stage = 'begin';
  private confirmed = false;
  private schema?: number;
  private automatic?: boolean;
  profileChange(region: boolean, auto: boolean) {
    context.exit(() => {
      this.record('data', 'profile-change', 'ok', { region });
      this.record('data', 'configuration', 'ok', { auto });
    });
  }

  constructor(
    root: string,
    private version: string,
    private mode: string,
  ) {
    this.history = join(root, 'diagnostics.jsonl');
    this.state = join(root, 'diagnostics-state.json');
    let interrupted = '';
    try {
      if (statSync(this.state).size > 1024) throw Error();
      const s = JSON.parse(readFileSync(this.state, 'utf8'));
      if (!s || typeof s !== 'object' || Array.isArray(s)) throw Error();
      if (validInt(s.run) && s.run < 1e9) this.run = s.run + 1;
      this.settings.enabled = s.enabled !== false;
      if (!this.settings.enabled) return;
      if (s.next === true && areas.includes(s.area))
        this.settings = { enabled: true, area: s.area, next: false, until: Date.now() + 900000 };
      if (['begin', 'ready', 'window', 'preload', 'vue', 'fatal'].includes(s.stage)) interrupted = s.stage;
    } catch (e) {
      if (reason(e) !== 'ENOENT') this.counts.corrupt++;
    }
    try {
      if (statSync(this.history).size > 2_000_000) throw Error();
      const raw = readFileSync(this.history, 'utf8').trimEnd().split('\n');
      // The summary and each subsequent event are independent JSON lines.
      try {
        const header = JSON.parse(raw.shift()!);
        if (!header || typeof header !== 'object' || Array.isArray(header)) throw Error();
        for (const key of Object.keys(this.counts) as (keyof ReturnType<typeof gaps>)[]) {
          if (validInt(header[key])) this.counts[key] += header[key];
        }
        if (validInt(header.written) && header.written <= Date.now()) this.written = header.written;
      } catch {
        this.counts.corrupt++;
      }
      for (const row of raw.slice(-limit)) {
        try {
          const e = JSON.parse(row);
          if (
            !e || ![e.at, e.last, e.times, e.run, e.op].every(validInt) ||
            e.at > e.last ||
            e.last > Date.now() + 60000 ||
            !validCode(e.code) ||
            !areas.includes(e.area) ||
            !outcomes.includes(e.result)
          )
            throw Error();
          const { at, last, times, run, op, area, code, result } = e;
          const entry = { at, last, times, run, op, area, code, result, data: clean(e.data ?? {}) };
          this.lines.push(entry);
          if (e.pin === true) this.pinned.add(entry);
        } catch {
          this.counts.corrupt++;
        }
      }
    } catch (e) {
      if (reason(e) !== 'ENOENT') this.counts.corrupt++;
    }
    this.checkpoint('begin');
    if (interrupted) this.record('startup', 'unconfirmed-' + interrupted, 'warn');
    this.record('startup', 'launch', 'ok', { build, app: this.version });
  }

  hasVue() {
    return this.stage === 'vue';
  }
  // Only tiny crash breadcrumbs and explicit privacy decisions are synchronous.
  rendererReady(stage: 'preload' | 'vue') {
    if (stage !== this.stage) this.checkpoint(stage);
  }
  checkpoint(stage: string) {
    this.stage = stage;
    if (!this.settings.enabled && stage !== 'disabled') return;
    try {
      writeFileSync(this.state + '.tmp', JSON.stringify({ ...this.settings, run: this.run, stage }), { mode: 0o600 });
      renameSync(this.state + '.tmp', this.state);
      this.stateFailure = '';
    } catch (e) {
      this.stateFailure = reason(e);
    }
  }

  label(key: string) {
    if (!this.settings.enabled || this.labels.size >= 10000 || (context.getStore()?.epoch ?? this.epoch) !== this.epoch)
      return 0;
    if (!this.labels.has(key)) this.labels.set(key, this.labels.size + 1);
    return this.labels.get(key)!;
  }

  // Collapse only consecutive *completed* idle polls. A changed decision,
  // user action, warning or parallel task keeps both timelines intact.
  private foldPoll() {
    const rows = this.lines;
    const start = rows.findLastIndex((e) => e.code === 'scan-request');
    const length = rows.length - start;
    if (start < length || length < 4 || !rows[start]?.data.auto || rows[start].result !== 'start') return;
    const latest = rows.slice(start);
    const previous = rows.slice(start - length, start);
    const fingerprint = (e: Entry) =>
      JSON.stringify([
        e.code,
        e.area,
        e.result,
        Object.entries(e.data).filter(([k]) => k !== 'scan' && k !== 'durationMs'),
      ]);
    if (
      latest.some(
        (e, i) =>
          e.run !== previous[i].run ||
          isProblem(e) ||
          e.result === 'retry' ||
          (e.op && e.op !== latest.at(-1)?.op) ||
          this.pinned.has(previous[i]) ||
          fingerprint(e) !== fingerprint(previous[i]),
      )
    )
      return;
    latest.forEach((e, i) => {
      e.at = previous[i].at;
      e.times += previous[i].times;
    });
    this.counts.grouped += length;
    rows.splice(start - length, length);
  }

  private trim() {
    const cutoff = Date.now() - week;
    while (this.lines[0]?.at < cutoff || this.lines.length > limit) {
      const index =
        this.lines[0]?.at < cutoff
          ? 0
          : Math.max(
              0,
              this.lines.findIndex((row) => !this.pinned.has(row)),
            );
      const [old] = this.lines.splice(index, 1);
      this.pinned.delete(old);
      this.counts.rotated += old.times;
    }
  }

  record(area: Area, code: string, result: Outcome, fields: Fields = {}) {
    const ctx = context.getStore();
    if (!this.settings.enabled || (ctx && ctx.epoch !== this.epoch)) return false;
    const at = Date.now();
    const verbose = at < this.settings.until && (this.settings.area === 'all' || this.settings.area === area);
    if (result === 'detail' && !verbose) {
      this.counts.skipped++;
      return false;
    }
    if (!validCode(code)) {
      this.counts.lost++;
      return false;
    }
    const second = Math.floor(at / 1000);
    if (second !== this.second) {
      this.second = second;
      this.burst = 0;
    }
    if (
      ++this.burst > 300 &&
      !(code === 'problem' && this.burst <= 310) &&
      area !== 'startup' &&
      !Object.hasOwn(policy, code)
    ) {
      this.counts.overflow++;
      return false;
    }
    const op = ctx?.op ?? (typeof fields.op === 'number' ? fields.op : 0);
    const data = clean(ctx?.scan ? { scan: ctx.scan, ...fields } : fields);
    delete data.op;
    // The player menu can still show a sync failure several scans later.
    if (code === 'problem' && data.syncError) {
      const sync = this.lines.findLast(e => e.run === this.run && e.code === data.syncError);
      if (sync?.result === 'error') data.sourceOp = sync.op;
    }
    if (code === 'wg-confirmed') this.confirmed = true;
    if (code === 'sqlite-ready') this.schema = Number(data.schema);
    if (code === 'configuration') this.automatic = !!data.auto;
    const entry: Entry = { at, last: at, times: 1, run: this.run, op, area, code, result, data };
    const last = this.lines.at(-1);
    if (
      last &&
      code !== 'problem' &&
      !Object.hasOwn(policy, code) &&
      last.run === this.run &&
      last.op === op &&
      last.code === code &&
      last.area === area &&
      last.result === result &&
      at - last.last < 60000 &&
      JSON.stringify(data) === JSON.stringify(last.data)
    ) {
      last.times++;
      last.last = at;
      this.counts.grouped++;
    } else {
      this.lines.push(entry);
      if (isProblem(entry)) {
        for (const e of this.lines.slice(-18)) this.pinned.add(e);
        this.protectUntil = at + 30000;
      }
      if (at < this.protectUntil) this.pinned.add(entry);
      while (this.pinned.size > 450) this.pinned.delete(this.pinned.values().next().value!);
    }
    if (code === 'scan-unchanged' && result === 'ok' && !verbose) this.foldPoll();
    this.trim();
    this.dirty = true;
    if (!this.timer && !this.writing) {
      this.timer = setTimeout(() => void this.flush(), 250);
      this.timer.unref();
    }
    return true;
  }

  private snapshot() {
    this.trim();
    const written = Date.now();
    return {
      written,
      body:
        [
          JSON.stringify({ ...this.counts, written }),
          ...this.lines.map((e) => JSON.stringify(this.pinned.has(e) ? { ...e, pin: true } : e)),
        ].join('\n') + '\n',
    };
  }

  async flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.writing) return this.writing;
    this.writing = (async () => {
      while (this.dirty && this.settings.enabled) {
        this.dirty = false;
        const epoch = this.epoch;
        const { body, written } = this.snapshot();
        try {
          await writeFile(this.history + '.tmp', body, { mode: 0o600 });
          if (epoch !== this.epoch) {
            await unlink(this.history + '.tmp');
            continue;
          }
          await rename(this.history + '.tmp', this.history);
          this.written = written;
          this.failure = '';
        } catch (e) {
          this.failure = reason(e);
          this.counts.lost++;
          break;
        }
      }
    })();
    try {
      await this.writing;
    } finally {
      this.writing = undefined;
    }
  }

  async reset(enabled: boolean) {
    this.epoch++;
    this.settings = { ...defaults(), enabled };
    clearTimeout(this.timer);
    this.timer = undefined;
    this.dirty = false;
    this.lines = [];
    this.pinned.clear();
    this.labels.clear();
    this.counts = gaps();
    this.automatic = undefined;
    this.confirmed = false;
    this.written = 0;
    this.failure = '';
    this.protectUntil = 0;
    this.significant = 0;
    this.burst = 0;
    this.checkpoint(enabled ? 'vue' : 'disabled');
    await this.writing;
    this.written = 0;
    for (const path of [this.history, this.history + '.tmp']) {
      try {
        unlinkSync(path);
      } catch (e) {
        if (reason(e) !== 'ENOENT') this.failure = reason(e);
      }
    }
  }

  async control(cmd: DiagnosticCommand): Promise<DiagnosticStatus> {
    if (cmd.action === 'clear' || cmd.action === 'off' || cmd.action === 'on')
      await this.reset(cmd.action === 'clear' ? this.settings.enabled : cmd.action === 'on');
    if (cmd.action === 'on') this.record('startup', 'enabled', 'ok');
    if (this.settings.enabled && (cmd.action === 'verbose' || cmd.action === 'stop')) {
      this.settings =
        cmd.action === 'verbose'
          ? { enabled: true, area: cmd.area, next: cmd.next, until: Date.now() + 900000 }
          : defaults();
      this.checkpoint(this.stage);
      this.record('startup', cmd.action, 'ok');
    }
    if (this.settings.until && Date.now() >= this.settings.until) this.settings.until = 0;
    return {
      ...this.settings,
      written: this.written,
      failure: this.stateFailure || this.failure,
      ...(cmd.action === 'preview' ? { report: this.report() } : {}),
    };
  }

  report() {
    this.trim();
    const rows = this.lines;
    const byArea = new Map<Area, { count: number; last: number }>();
    const pending = new Map<string, Entry>();
    for (const e of rows) {
      if (isProblem(e)) {
        const prev = byArea.get(e.area);
        byArea.set(e.area, { count: (prev?.count ?? 0) + e.times, last: e.last });
      }
      if (Object.hasOwn(policy, e.code)) {
        const key = e.run + '/' + e.op;
        if (e.result === 'start') pending.set(key, e);
        else pending.delete(key);
      }
    }
    const lastScan = rows.findLast((e) => e.code === 'scan-complete');
    const scanRows = rows.filter(
      (e) => lastScan && e.run === lastScan.run && e.op === lastScan.op && e.area === 'recovery',
    );
    // A renderer reload or a simultaneous manual request may share a running
    // poll. Either consumer can be the one that actually updates the view.
    const consumers = new Set([lastScan?.op]);
    for (const e of rows) {
      if (lastScan && e.run === lastScan.run && e.code === 'scan-shared' && e.data.sourceOp === lastScan.op)
        consumers.add(e.op);
    }
    const latestUI = rows.findLast(
      (e) =>
        e.run === lastScan?.run &&
        consumers.has(e.op) &&
        ['scan-applied', 'scan-unchanged', 'scan-stale'].includes(e.code),
    );
    const rendered =
      latestUI &&
      rows.findLast(
        (e) =>
          e.run === latestUI.run &&
          e.at >= latestUI.at &&
          e.data.version === latestUI.data.version &&
          ['session-view', 'monitor-view'].includes(e.code) &&
          e.result !== 'cancel',
      );
    const issue = rows.findLast((e) => e.result === 'error' || e.result === 'timeout');
    const wgIssue = rows.findLast(e => isProblem(e) && /^wg-(auth-|link-|removal-|revocation-)/.test(e.code));
    const failedIpc = rows.findLast(e => e.result === 'error' && Object.hasOwn(policy, e.code));
    const cause = failedIpc && rows.findLast(e =>
      e.run === failedIpc.run && e.op === failedIpc.op && e.code.startsWith('failure-'));
    const beforeIssue = issue && rows.findLast((e) => e.at < issue.at && e.run === issue.run && e.result === 'ok');
    const game = rows.findLast((e) => e.data.game)?.data.game;
    // An HTTP 200 can still end in a rejected table or a malformed feed.
    const sources = [
      ['replay-blocks'], ['garage-read'], ['dossier-read'], ['wg-observation'],
      ['xvm-http', 'xvm-table', 'xvm-fallback', 'xvm-invalid', 'xvm-partial'],
      ['tomato-http', 'tomato-table', 'tomato-fallback', 'tomato-invalid', 'tomato-partial'],
      ['news-http', 'news-invalid', 'news-partial'],
    ]
      .map((codes) => rows.findLast((e) => codes.includes(e.code)))
      .filter((e) => e != null)
      .map((e) => e.code + ' ' + e.result + ' ' + stamp(e.last));
    const wg = this.confirmed ? 'confirmed' : wgConfiguration;
    const fmt = (e: Entry) => {
      const fields = Object.entries(e.data).map(([k, v]) =>
        k === 'battle' ? 'B' + String(v).padStart(2, '0') : k + '=' + v,
      );
      return [
        e.code === 'problem' ? '>>> PROBLEM' : '',
        stamp(e.at),
        e.times > 1 ? '×' + e.times + ' → ' + stamp(e.last) : '',
        'R' + e.run + '/O' + e.op,
        e.result === 'error' || e.result === 'timeout'
          ? 'ERROR'
          : e.result === 'warn' || e.result === 'retry'
            ? 'WARN'
            : e.result === 'detail'
              ? 'DEBUG'
              : 'INFO',
        e.area,
        e.code,
        e.result,
        ...fields,
      ]
        .filter(Boolean)
        .join(' ');
    };
    return [
      'Hulldown · TXT v1 · ' + this.version + ' · build ' + build,
      process.platform +
        ' ' +
        release() +
        ' ' +
        process.arch +
        ' · ' +
        this.mode +
        ' · Electron ' +
        (process.versions.electron ?? '—') +
        ' · SQLite schema ' +
        (this.schema ?? '—') +
        ' · WoT ' +
        (game ?? '—'),
      'WG ' +
        wg +
        ' · ' +
        (this.confirmed
          ? 'API odpowiedziało poprawnie w tym uruchomieniu'
          : wgConfiguration === 'configured'
            ? 'konfiguracja obecna, brak potwierdzonej odpowiedzi WG'
            : 'tylko lokalne źródła wyników'),
      'UTC ' +
        stamp(rows[0]?.at) +
        ' — ' +
        stamp(Date.now()) +
        ' · lokalnie UTC' +
        -new Date().getTimezoneOffset() / 60,
      'Zapis ' +
        (this.stateFailure || this.failure || (!this.settings.enabled ? 'off' : this.written ? 'ok' : 'RAM')) +
        ' · ostatni zapis ' +
        stamp(this.written) +
        ' · ' +
        (this.settings.until > Date.now()
          ? 'verbose ' + this.settings.area + ' → ' + stamp(this.settings.until)
          : 'standard'),
      'Pominięte szczegóły / utracone zapisy / zgrupowane / rotacja / uszkodzone / nadmiar: ' +
        Object.values(this.counts).join(' / '),
      'Ostatnie odczyty: ' + (sources.join(' | ') || 'brak danych'),
      ...(wgIssue ? ['Ostatni problem z kontem WG · ' + fmt(wgIssue)] : []),
      'Autoskan ' + (this.automatic ?? '—') + ' · ostatni skan ' + (lastScan ? fmt(lastScan) : 'brak zakończenia'),
      'Odbiór skanu: ' +
        (latestUI?.code ?? 'niepotwierdzony') +
        ' · widok: ' +
        (rendered ? rendered.code + ' ' + rendered.result : 'brak potwierdzenia dla tej wersji danych'),
      'Decyzje odzyskiwania: ' + ([...new Set(scanRows.map((e) => e.code))].join(', ') || 'brak danych'),
      'Problemy: ' +
        ([...byArea].map(([a, s]) => a + ' ×' + s.count + ' ' + stamp(s.last)).join(' | ') ||
          'brak w zapisanym zakresie'),
      ...(failedIpc && cause ? ['Ostatni błąd IPC · ' + failedIpc.code + ' · ' + fmt(cause)] : []),
      ...(issue
        ? [
            'Ostatni błąd lub limit: ' + fmt(issue),
            'Poprzedni sukces: ' + (beforeIssue ? fmt(beforeIssue) : 'brak danych'),
          ]
        : []),
      'W toku / bez zakończenia: ' + ([...pending.values()].map(fmt).join('\n') || '—'),
      'Brak wpisu nie potwierdza sukcesu. skip = pominięto, empty = sprawdzono bez wyniku, unknown = brak rozstrzygnięcia.',
      'R = uruchomienie, O = operacja IPC i wynik w UI, scan = skan. B = bitwa w obrębie uruchomienia.',
      'pending = oczekuje. denied = brak dostępu. busy = plik zajęty. format = nieznany format. unmatched = brak dopasowania.',
      'no-baseline = brak wcześniejszych liczników. ambiguous = niejednoznaczna suma. saved = zapisano. scan-applied = odebrano w UI.',
      'Po zapisie sprawdź scan-applied i session-view. Przy lukach powtórz z logami szczegółowymi i oznacz problem.',
      '',
      ...rows.map(fmt),
      '',
    ].join('\n');
  }
}

// Export is independent of the history writer, including when that writer is stalled.
export async function saveReport(file: string, report: string) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(tmp, report, { flag: 'wx', mode: 0o600, flush: true });
    if (/\.txt$/i.test(file)) await rename(tmp, file);
    else {
      // The chooser only confirmed the typed name. Never overwrite an
      // existing TXT when the extension must still be added.
      await link(tmp, file + '.txt');
      await unlink(tmp);
    }
    return 'saved' as const;
  } catch {
    await unlink(tmp).catch(() => {});
    return 'error' as const;
  }
}
