import type { RecordingEvents, ShellType, ShotEffect } from '../../shared/types/battle-map';
import { tr } from '../i18n';
import { number, replayTime } from './format';
import type { RecordingRow } from './replay-focus';
import { effectLabel, shotDescription, shotEffectLabel, shotOutcomeLabel, zeroHitDescription } from './shot-effects';

interface LogRow extends RecordingRow {
  time: number;
  slot?: number;
  ammo?: ShellType;
  tank?: string;
  hp?: number;
  effects?: ShotEffect[];
  effect?: string;
  unknown?: boolean;
  label: string;
}

function filters(rows: LogRow[], incoming: boolean, report?: RecordingEvents['incomingReport']) {
  const options = [
    { key: 'all', label: tr('All'), rows },
    { key: 'ricochet', label: tr('Ricochet'), rows: rows.filter(r => r.effects?.includes('ricochet')), reported: report?.ricochets },
    { key: 'blocked', label: tr('No penetration'), rows: rows.filter(r => r.effects?.some(e => e === 'blocked' || e === 'deflectedBlocked')) },
    { key: 'deflected', label: tr('Deflection'), rows: rows.filter(r => r.effects?.some(e => e === 'deflected' || e === 'deflectedBlocked')) },
    { key: 'unconfirmed', label: tr('Penetration unconfirmed'), rows: rows.filter(r => r.effects?.includes('unconfirmed')) },
    { key: 'zero', label: tr('0 HP'), rows: rows.filter(r => r.hp === 0), reported: report?.zeroHits },
    { key: 'damage', label: tr(incoming ? 'HP loss' : 'Damage dealt'), rows: rows.filter(r => r.hp) },
  ];
  if (!incoming) options.push({ key: 'unknown', label: tr('Unknown shot outcome'), rows: rows.filter(r => r.unknown) });
  return options.filter(option => !['deflected', 'unconfirmed'].includes(option.key) || option.rows.length).map(option => ({
    ...option,
    mismatch: option.reported != null && option.reported !== option.rows.length,
  }));
}

// Keep the original kind and index. Rows on the receiving side merge two independent
// timelines, and sorting or filtering must not change which event the user selects.
export function recordingColumns(events: RecordingEvents) {
  const shots: LogRow[] = events.shots.map(({ time, target, ammo, outcome }, index) => {
    const description = target ? shotDescription(target) : shotOutcomeLabel(outcome);
    return {
      kind: 'shot', index, time, ammo, tank: target?.name ?? description, slot: target?.slot, hp: target?.dealt,
      effect: shotEffectLabel(target), effects: target?.dealt === 0 ? target.effects : undefined,
      unknown: !target && !outcome,
      label: tr('Show shot {0} on the timeline at {1}', index + 1, replayTime(time)) + ' · ' + description,
    };
  });
  const received: LogRow[] = [
    ...events.losses.map(({ time, attacker, lost, ammo }, index) => ({
      kind: 'loss' as const, index, time, ammo, tank: attacker?.name, slot: attacker?.slot, hp: -lost,
      label: tr('Show the loss of {0} HP on the timeline at {1}', number(lost), replayTime(time))
        + (attacker ? ' · ' + attacker.name : ''),
    })),
    ...(events.zeroHits ?? []).map((hit, index) => ({
      kind: 'zeroHit' as const, index, time: hit.time, ammo: hit.ammo, tank: hit.attacker.name, slot: hit.attacker.slot, hp: 0,
      effects: hit.effects, effect: effectLabel(hit.effects),
      label: tr('Show incoming hit on the timeline at {0}', replayTime(hit.time)) + ' · ' + zeroHitDescription(hit),
    })),
  ].sort((a, b) => a.time - b.time);
  return [
    { kind: 'shot' as const, label: tr('My shots'), options: filters(shots, false) },
    { kind: 'loss' as const, label: tr('Hits and HP losses'), options: filters(received, true, events.incomingReport) },
  ].filter(column => column.options[0].rows.length || column.options.some(option => option.mismatch));
}
