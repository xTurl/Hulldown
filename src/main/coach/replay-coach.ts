import type { Message } from '../../shared/i18n';
import type { BattleContext, CoachLesson } from '../../shared/types';
import type { Report } from '../../shared/utils/training';
import { formatTankName } from '../../shared/utils/vehicles';
import type { ReplayEvidence } from '../services/replay-evidence';
import { getVehicle } from '../services/wg-data';
import { shootingTips } from './insights';

function tankName(tank: { key: string; tankId: number }) {
  return getVehicle(tank.tankId)?.name || formatTankName(tank.key).replace(/^CS (\d+)$/, 'CS-$1');
}

export function battleContext(data: ReplayEvidence): BattleContext {
  const moments = (data.moments ?? []).map(({ tank, ...event }) => ({
    ...event, name: tank && tankName(tank),
  }));
  const opponents = (data.duels ?? []).map(({ key, tankId, ...totals }) => ({
    name: tankName({ key, tankId }), ...totals,
  })).sort((a, b) => b.taken - a.taken || b.dealt - a.dealt);
  // Two opponents can bring the same tank. Do not combine their results.
  const names = opponents.map(o => o.name);
  opponents.forEach((opponent, i) => {
    const name = opponent.name;
    if (names.indexOf(name) !== names.lastIndexOf(name))
      opponent.name += ' #' + names.slice(0, i + 1).filter(value => value === name).length;
  });
  return { unseen: data.exposure?.unseen, moments, opponents };
}

const blindFireAdvice = 'If an unseen enemy hits you, break the line of fire behind solid cover. Wait for a spot or change angle before peeking again.';
const tradeAdvice = 'After taking a hit, pull back while reloading. Peek again when an ally can fire at the same target.';
const followUp = 'Before firing, choose a way back into cover. Use the reload to look for another angle.';

// A duel sums one opponent over the entire battle. Never link an unseen hit
// to a particular tank, assume consecutive hits or infer a player's route.
export function battleLesson(text: Message, b: Report, data: ReplayEvidence, context: BattleContext,
  direct: boolean, fallback?: string): CoachLesson | undefined {
  const { moments, opponents } = context;
  const alone = moments.find(m => m.kind === 'alone' && m.enemies >= 3);
  const soloKill = alone && moments.slice(moments.indexOf(alone) + 1).some(m => m.kind === 'kill');
  const death = moments.find(m => m.kind === 'death');
  const top = opponents[0];
  const best = opponents.filter(o => o.dealt > o.taken && o.dealt >= b.damage * .2)
    .sort((a, b) => (b.dealt - b.taken) - (a.dealt - a.taken))[0];
  const { unseen, maxHp } = data.exposure ?? {};
  const costly = top && maxHp && top.taken >= maxHp * .4 && top.incoming >= 2 && !top.dealt;
  const unseenLoss = unseen != null && maxHp && unseen >= maxHp * .4;
  let strength: string | undefined;
  if (alone && soloKill) {
    strength = text('You were the last ally against {0} enemies and still scored a kill.', alone.enemies);
  } else if (b.assist > 0 && b.assist >= b.damage) {
    strength = text('Your spotting and tracking helped allies deal {0} damage.', text.integer(b.assist));
  } else if (best && !best.taken) {
    strength = text('You dealt {0} damage to {1} and lost no HP to that vehicle.', text.integer(best.dealt), best.name);
  } else if (direct && b.hits >= 4 && b.pens === b.hits) {
    strength = text('All {0} direct hits penetrated.', b.hits);
  } else if (best) {
    strength = text('Against {0} you dealt {1} damage and took {2}.', best.name, text.integer(best.dealt), text.integer(best.taken));
  }

  if (alone) return {
    strength, focus: soloKill ? undefined : text('You were the last ally facing {0} enemies.', alone.enemies),
    next: text('When outnumbered, use terrain to face one gun at a time. Prioritise a target you can finish in one shot.'),
  };
  if (death && death.enemies > 0 && death.allies + 1 >= death.enemies + 4) {
    const lead = text('Just before you were destroyed, your team led {0} to {1} in surviving vehicles.', death.allies + 1, death.enemies);
    return { strength, topic: 'incoming', focus: lead + (costly ? ' ' + unanswered(text, top) : ''),
      next: text('With a big lead, wait for an ally to cover your advance. If you take a hit, pull back and let the second gun engage.') };
  }
  if (costly) return { strength, topic: 'incoming', focus: unanswered(text, top), next: text(unseenLoss ? blindFireAdvice : tradeAdvice) };
  if (unseenLoss) return { strength, topic: 'unseen',
    focus: text('Unseen opponents took {0} of your {1} HP.', text.integer(unseen), text.integer(maxHp)),
    next: text(blindFireAdvice) };
  const armour = direct && opponents.find(o => o.hits >= 2 && o.pens === 0);
  if (armour) return { strength,
    focus: text('None of your {0} hits on {1} penetrated.', armour.hits, armour.name),
    next: text(shootingTips.penetration) };
  if (fallback) return { strength, next: fallback };
  if (strength && b.assist > 0 && b.assist >= b.damage) return { strength,
    next: text('Before spotting another lane, check that allied guns can reach it. Pull back if your support moves away.') };
  if (strength && best && !best.taken) return { strength,
    next: text('Look for another enemy engaged with an ally. Fire from the side and pull back before the turret turns.') };
  if (strength && best) return { strength, next: text(tradeAdvice) };
  if (strength) return { strength, next: text(followUp) };
  if (top?.taken && top.dealt < top.taken) return {
    topic: 'incoming',
    focus: text('Your largest loss was against {0}. You lost {1} HP and dealt {2} damage.',
      top.name, text.integer(top.taken), text.integer(top.dealt)),
    next: text(tradeAdvice),
  };
  if (death && death.name) return {
    topic: 'incoming',
    focus: text('{0} destroyed your vehicle. There were {1} allies and {2} enemies left.', death.name, death.allies, death.enemies),
    next: text(death.allies < death.enemies ? tradeAdvice : followUp),
  };
}

function unanswered(text: Message, opponent: BattleContext['opponents'][number]) {
  return text('{0} hit you {1} times and cost you {2} HP. You dealt no damage to that vehicle.',
    opponent.name, opponent.incoming, text.integer(opponent.taken));
}

export function tankLesson(text: Message, rows: Report[], evidence: Map<number, ReplayEvidence>): CoachLesson | undefined {
  // Use one tank variant and only observations with their own denominator.
  const sample = rows.flatMap(b => {
    const data = evidence.get(b.id);
    return b.tankKey === rows[0].tankKey && data?.exposure ? [{ b, ...data.exposure, duels: data.duels }] : [];
  });
  if (sample.length < 5 || sample.length * 3 < rows.length * 2) return;
  const recent = sample.slice(0, 10);
  const count = recent.filter(s => s.unseen * 2 >= s.maxHp).length;
  const taken = sample.reduce((sum, s) => sum + s.b.damageReceived, 0);
  const unseen = sample.reduce((sum, s) => sum + s.unseen, 0);
  if (taken && count >= 2 && count * 4 >= recent.length) return {
    focus: text('In {0} of your last {1} replays, unseen opponents took at least half your HP.', count, recent.length) + ' ' +
      text('Across {0} replays they accounted for {1} of {2} HP lost ({3}%).',
        sample.length, text.integer(unseen), text.integer(taken), text.decimal(100 * unseen / taken)),
    next: text(blindFireAdvice),
  };
  const paired = recent.filter(s => s.duels);
  const costly = paired.filter(s => s.duels?.some(d => d.incoming >= 2 && !d.dealt && d.taken >= s.maxHp * .4));
  if (paired.length >= 5 && costly.length >= 2 && costly.length * 4 >= paired.length) return {
    focus: text('In {0} of {1} recent replays, one opponent took at least 40% of your HP without taking damage from you.',
      costly.length, paired.length),
    next: text(tradeAdvice),
  };
}
