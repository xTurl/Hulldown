import type { BattleMap, IncomingHit, RecordedZeroHit, ShellType, ShotEffect, ShotOutcome, ShotTarget } from '../../shared/types/battle-map';
import { tr } from '../i18n';
import { number } from './format';

const labels: Record<ShotEffect, string> = {
  ricochet: 'Ricochet', blocked: 'No penetration', critical: 'Critical hit', unconfirmed: 'Penetration unconfirmed',
  deflectedBlocked: 'Deflection → stopped by armor', deflected: 'Deflection',
  trackHit: 'Track hit', trackDamaged: 'Track damaged', wheelHit: 'Wheel hit', wheelDamaged: 'Wheel damaged',
  chassisHit: 'Suspension hit', chassisDamaged: 'Suspension damaged', gunHit: 'Gun hit', gunDamaged: 'Gun damaged',
  moduleHit: 'Module hit', moduleDamaged: 'Module damaged',
};

const outcomes: Record<ShotOutcome, string> = {
  ground: 'Hit the ground', obstacle: 'Hit an obstacle', stone: 'Hit a stone surface',
  water: 'Hit water', miss: 'Miss',
};

export function shotOutcomeLabel(outcome?: ShotOutcome) {
  return outcome ? tr(outcomes[outcome]) : tr('Unknown shot outcome');
}

export function effectLabel(effects?: ShotEffect[]) {
  return effects?.map(effect => tr(labels[effect])).join(' · ');
}

export function shotEffectLabel(target?: ShotTarget) {
  return target?.dealt === 0 ? effectLabel(target.effects) : undefined;
}

export function withAmmo(label: string, ammo?: ShellType) {
  return ammo ? label + ' · ' + ammo : label;
}

export function hitAmmo(map: BattleMap, hit: IncomingHit) {
  return hit.lossIndex == null ? undefined : map.events?.losses[hit.lossIndex]?.ammo;
}

export function zeroHitDescription({ attacker, effects }: RecordedZeroHit) {
  const effect = effectLabel(effects);
  return attacker.name + ' · 0 HP' + (effect ? ' · ' + effect : '');
}

export function shotDescription(target: ShotTarget) {
  const hit = tr('Hit {0} for {1} HP', target.name, number(target.dealt));
  const effect = shotEffectLabel(target);
  return effect ? hit + ' · ' + effect : hit;
}

export function selectedImpact(events: BattleMap['events'], row?: { kind: 'shot' | 'loss' | 'zeroHit'; index: number }) {
  if (!row || !events) return;
  if (row.kind === 'shot') {
    const shot = events.shots[row.index];
    if (!shot) return;
    const { target, ammo } = shot;
    const result = target ? shotEffectLabel(target) || (target.dealt ? tr('Damage dealt') : tr('Hit')) : shotOutcomeLabel(shot.outcome);
    return {
      title: target ? result + ' · ' + number(target.dealt) + ' HP' : result,
      effects: target?.effects, ammo, slot: target?.slot, outgoing: true,
      detail: [tr('Shot {0}', row.index + 1), target?.name].filter(Boolean).join(' · '),
    };
  }
  const impact = row.kind === 'zeroHit' ? events.zeroHits?.[row.index] : events.losses[row.index];
  if (!impact) return;
  const effects = 'effects' in impact ? impact.effects : undefined;
  return {
    title: 'lost' in impact ? tr('HP loss') + ' · −' + number(impact.lost) + ' HP'
      : (effectLabel(effects) || tr('Hit')) + ' · 0 HP',
    effects, ammo: impact.ammo, detail: impact.attacker?.name, slot: impact.attacker?.slot, outgoing: false,
  };
}
