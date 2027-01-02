import type { FiringPosition } from '../../shared/types/battle-map';
import { decisionSeconds } from '../../shared/utils/replay-support';
import type { ReplayEvent } from '../../shared/utils/replay-timeline';
import { tr } from '../i18n';
import { number } from './format';

export function tacticalAdvice(event: ReplayEvent) {
  const { alone, exchange, maneuver, support } = event;
  if (alone) return tr('You were the last tank on your team. Use cover to face one enemy at a time.');
  if (exchange) return tr('Shots fired in the next {0} s dealt at least {1} damage. You lost {2} HP. Could you have reached cover after your last shot?',
    decisionSeconds, number(exchange.dealt), number(exchange.lost));
  if (event.flank) return maneuver
    ? tr('Consider regrouping towards {0} if the way is clear. Check for crossfire before you move.', maneuver.sector)
    : tr('Check the way back to cover before trading again. Can you hold the flank until help arrives?');
  if (!support) return;
  if (support.returning)
    return tr('You were moving back towards spawn. Check which firing lanes you had to cross on the way out.');
  if (!support.hit && !support.threat)
    return support.advanced
      ? tr('You moved away from your allies. Check whether they could still cover your next position.')
      : tr('Your allies moved back towards spawn. Check whether you can still hold this position or should regroup with them.');
  if (support.fallback)
    return tr('An ally was in {0}. If the route was clear, consider falling back towards that sector before the next exchange.', support.fallback);
  return tr('This was a good time to check your way out. If the route was clear, consider falling back behind cover before the next exchange.');
}

export function shotLossAdvice(shot: FiringPosition) {
  if (shot.lostAtFire || (shot.firstLossDelay ?? Infinity) < 1)
    return tr('Review the seconds before you fired. Which enemy guns could already reach your position?');
  if (!shot.lost) return;
  if (shot.moved != null && shot.moved < 2)
    return tr('Next time, leave room to reverse. Pull back behind cover as soon as you fire and reload there.');
  return tr('Before the next shot, choose a spot where you can break the enemy’s line of fire with a short move.');
}
