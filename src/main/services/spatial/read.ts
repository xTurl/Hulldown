import fs from 'node:fs';
import path from 'node:path';
import type { BattleMapResult } from '../../../shared/types/battle-map';
import { normalizeMapName } from '../../../shared/utils/mapNames';
import { battleTypeLabel, replayDate, regionFromServer } from '../replay-parser';
import { recordingTeams, recordingOpponents, startingTeams, type RecordingTeam } from '../replay-evidence';
import { analyseRecording, type Match, type Recording } from './analysis';
import { withMap } from './map-files';

export interface MapRequest {
  dir: string;
  filename?: string;
  match: Match;
  garage?: { mapName: string; battleType: string; survived: boolean };
}

function readSmall(file: string, limit: number) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.size > limit || stat.size < 16) throw Error('Unsupported file');
  const fd = fs.openSync(file, 'r');
  try {
    const data = Buffer.alloc(stat.size);
    if (fs.readSync(fd, data, 0, stat.size, 0) !== stat.size) throw Error('Short read');
    return data;
  } finally { fs.closeSync(fd); }
}

function candidates({ dir, filename, match }: MapRequest) {
  if (filename && path.basename(filename) === filename && filename.endsWith('.wotreplay')) return [filename];
  // The folder index may still be warming up when opening an old result.
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = new Date(match.playedAt);
  const prefix = date.getFullYear() + pad(date.getMonth() + 1) + pad(date.getDate()) +
    '_' + pad(date.getHours()) + pad(date.getMinutes()) + '_';
  return fs.readdirSync(dir).filter(name => name.startsWith(prefix) && name.endsWith('.wotreplay')).slice(0, 4);
}

function source(request: MapRequest) {
  const { dir, match, garage } = request;
  for (const name of candidates(request)) {
    try {
      const file = readSmall(path.join(dir, name), 16 * 1024 * 1024);
      const blocks = file.readUInt32LE(4);
      if (blocks !== 2 && !(blocks === 1 && garage)) continue;
      const offset = 12 + file.readUInt32LE(8);
      if (offset + 8 >= file.length) continue;
      const header = JSON.parse(file.toString('utf8', 12, offset));
      if (typeof header?.serverName !== 'string' || typeof header.dateTime !== 'string' ||
          (header.playerID !== match.accountId && header.playerID !== 0) || regionFromServer(header.serverName) !== match.region ||
          replayDate(header.dateTime) !== match.playedAt || header.playerVehicle !== match.tankKey ||
          header.battleType !== 1 || typeof header.mapName !== 'string') continue;
      const setup = { file, map: header.mapName, standard: header.gameplayID === 'ctf', version: header.clientVersionFromExe,
        build: header.clientVersionFromXml, resumed: header.playerID === 0 };
      if (blocks === 1 && garage) {
        if (setup.resumed || typeof header.mapDisplayName !== 'string' || typeof header.gameplayID !== 'string' ||
            normalizeMapName(header.mapDisplayName) !== garage.mapName ||
            battleTypeLabel(header.gameplayID) !== garage.battleType) continue;
        const roster = startingTeams(header.vehicles, header.playerName, match.tankKey, match.lifeTime);
        if (!roster) continue;
        return { ...setup, ...roster, garage, opponents: undefined, unseen: undefined };
      }
      const end = offset + 4 + file.readUInt32LE(offset);
      if (end + 8 >= file.length) continue;
      const block = JSON.parse(file.toString('utf8', offset + 4, end).replace(
        /("arenaUniqueID"\s*:\s*)(\d{16,})(?=\s*[,}])/g, '$1"$2"',
      ));
      if (!Array.isArray(block)) continue;
      const [result, roster] = block;
      if (result?.arenaUniqueID == null || !result.common || !result.personal || !result.vehicles) continue;
      const arena = String(result.arenaUniqueID);
      if ((arena !== match.arenaId && (!/^\d+$/.test(arena) || String(Number(arena)) !== match.arenaId)) ||
          result.common.bonusType !== 1 || result.common.duration !== match.duration) continue;
      const personal = Object.keys(result.personal).filter(k => k !== 'avatar');
      if (personal.length !== 1 || result.personal[personal[0]]?.accountDBID !== match.accountId) continue;
      const keys = Object.keys(result.vehicles).filter(k => Array.isArray(result.vehicles[k]) &&
        result.vehicles[k][0]?.accountDBID === match.accountId);
      const id = Number(keys[0]);
      if (keys.length !== 1 || !Number.isSafeInteger(id) || id < 1 || id > 0xffffffff) continue;
      const [player] = result.vehicles[keys[0]];
      if (player.shots !== match.shots || player.lifeTime !== match.lifeTime || player.damageReceived !== match.damageReceived) continue;
      const report = result.personal[personal[0]];
      const opponents = recordingOpponents(report, match.accountId, result.vehicles, roster);
      const teams = recordingTeams(report, match.accountId, result.vehicles, roster, match.duration, result.players);
      return { ...setup, id, opponents, teams, unseen: report.damageReceivedFromInvisibles, garage: undefined };
    } catch { /* a missing or rewritten replay must never replace a report */ }
  }
}

interface Reader {
  memory: WebAssembly.Memory;
  reserve(length: number): number;
  read(ptr: number, length: number, vehicle: number, enemies: number, allies: number): bigint;
}

function teamIds(wasm: Reader, team: RecordingTeam | undefined, count: number) {
  if (team?.size !== count) return 0;
  const ids = wasm.reserve(count * 4);
  if (ids) {
    const data = new DataView(wasm.memory.buffer, ids, count * 4);
    Array.from(team.keys()).forEach((key, i) => data.setUint32(i * 4, key, true));
  }
  return ids;
}

export function readBattleMap(request: MapRequest, reader: WebAssembly.Module): BattleMapResult {
  const replay = source(request);
  if (!replay) return { status: 'missing' };
  const { file, id, map, version, build } = replay;
  if (replay.resumed || !['2.3.0.0', '2.4.0.0', '2.4.1.0', '2.4.2.0'].includes(version)) return { status: 'unsupported' };
  // No host imports. Each instance has a fixed 192 MiB ceiling.
  const wasm = new WebAssembly.Instance(reader).exports as unknown as Reader;
  const start = wasm.reserve(file.length);
  if (!start) return { status: 'unavailable' };
  new Uint8Array(wasm.memory.buffer, start, file.length).set(file);
  const packed = wasm.read(start, file.length, id, teamIds(wasm, replay.teams?.enemies, 15), teamIds(wasm, replay.teams?.allies, 14));
  const length = Number(packed >> 32n);
  if (length <= 0 || length > 4 * 1024 * 1024) return { status: 'unsupported' };
  const recording: Recording = JSON.parse(Buffer.from(wasm.memory.buffer, Number(packed & 0xffffffffn), length).toString('utf8'));
  let olderMap = true;
  try {
    const installed = readSmall(path.resolve(request.dir, '..', 'version.xml'), 64 * 1024);
    const tag = /<version>\s*(v\.\d+\.\d+\.\d+\.\d+ #\d+)\s*<\/version>/.exec(installed.toString())?.[1];
    olderMap = !tag || typeof build !== 'string' || !build.endsWith(tag);
  } catch { /* No terrain conclusions across unknown builds. */ }
  try {
    return withMap(request.dir, map, data => {
      const result = analyseRecording(recording, request.match, data, olderMap, replay.opponents, replay.unseen, replay.teams, replay.garage);
      if (result && !olderMap && replay.standard && data.bases) result.bases = data.bases;
      return result;
    }) ?? { status: 'unsupported' };
  } catch { return { status: 'map-missing' }; }
}
