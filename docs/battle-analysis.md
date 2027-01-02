# How Hulldown analyzes a battle

[Documentation](README.md) · [Review a battle](player-guide.md#review-a-battle) · [Replay formats](replay-evidence.md) · [Session coaching](insights.md)

Why might Coach suggest falling back at **0:44** when the hit came at **0:52**? In the [example below](#why-the-timeline-highlights-044), your last nearby ally was destroyed eight seconds before you lost 400 HP. Coach highlights the moment you could have noticed the change.

Hulldown runs these checks locally after the battle. It uses fixed rules and fills in the numbers in prewritten advice. Your replay stays on your computer. Coaching works without a language model, public account statistics or a WN8 or WNX score.

## From a replay to a report

| View | What Hulldown reads | What you can learn |
|---|---|---|
| **Statistics** | The [folder scan](../src/main/services/replay-scan.ts) reads the map, vehicle, start time and available results from the replay and saves them in SQLite. | How much damage you dealt, assisted and received. When the opponent totals match your personal result, you can also see totals by enemy tank. |
| **Coach** | A [complete result](../src/main/coach/local-coach.ts) for a single-vehicle Random Battle, plus any verified opponent totals, unseen damage and destruction order. | What went well, one action to try next time and, with enough history, how your damage compares with earlier battles. |
| **Route and shots** and **Battle timeline** | When you open battle details, Hulldown [reopens the original recording](../src/main/services/battle-map.ts), checks it against the saved battle and loads the map from your WoT installation. | Where you drove and fired, when you took direct hits that cost HP, and which vehicles your client recorded nearby. |

If you move a replay, you can still read the saved report. The route and other tanks' positions stay in the original file. A [matching garage report](replay-evidence.md#input-boundaries) can restore a missing result. An estimate from vehicle counters can contribute to session totals but cannot supply a coaching lesson.

## How Coach chooses a lesson

The [battle rules](../src/main/coach/replay-coach.ts) check key events first. Being the last ally against at least three enemies takes priority, followed by losing your tank while your team leads by at least four surviving vehicles. Coach also checks costly exchanges, damage from unseen enemies and repeated hits without penetration.

In a [test battle](../src/__tests__/replay-coach.test.ts), your team leads **15 to 11** just before you are destroyed. A CS-63 hit you four times and took 1,369 of your 1,700 HP. You dealt it no damage. Coach leads with the team advantage, mentions the CS-63 and suggests waiting for an ally to cover your advance. The four hits could have happened in separate encounters.

With fewer details, Coach can still flag an early loss or a shooting problem. For example, destruction at 1:59 counts as an early loss. Surviving a match that ends at 1:59 does not. For a damage comparison, Coach takes up to 30 earlier full reports in the same tank and keeps those in the same mode from the past 90 days. At least five must remain.

## Why the timeline highlights 0:44

This separate [timeline test](../src/__tests__/replay-tactics.test.ts) follows two teammates in identical tanks. Their letters let you track them individually.

| Elapsed time | What the recording shows | What changes |
|---|---|---|
| 0:34 | Allies A and B are close to you. | Two allies are within 150 m. |
| 0:42 | A moves back towards your starting position and leaves the circle. | B is still nearby. |
| **0:44** | B is destroyed. | The last nearby ally is gone. Coach marks **Consider falling back** here. |
| 0:52.3 | A direct hit costs you 400 HP. | You are still outside the 150 m range of every recorded ally. |

The [support check](../src/shared/utils/replay-support.ts) looks for an ally within 120 m in the previous 15 seconds, then at least six seconds with no ally recorded within 150 m. To avoid flagging a small drift across the circle, Coach also checks for separation of at least 180 m or the loss of all allies at the decision or within the next six seconds. A gap in a nearby ally's track can block the warning. Coach gives priority to a decision followed 3–15 seconds later by a confirmed damaging hit while you remain isolated.

Use **With allies** to compare the formation before the loss. Could you still reach cover at 0:44? When Coach finds a [suitable allied position](replay-evidence.md#battle-timeline), a dashed arrow can point towards that square. You need to judge whether the ground was passable and the ally had a firing lane.

## Reading the map alongside the numbers

- **A 3–1 flank can still leave you with zero nearby allies.** The flank counts you and two teammates anywhere in the same band of rows or columns. Both teammates can be more than 150 m away.
- **Enemy positions reflect what your client recorded.** The timeline includes enemies spotted outside draw range when they appear on your minimap. It cannot tell who spotted a tank. Grey markers indicate past sightings. For 15 seconds after losing contact, Coach shows the count separately with a grey plus, flags uncertain odds and avoids suggesting a move towards that position. Only visible enemies can establish a numerical disadvantage.
- **A hit after your shot can be a coincidence.** Hulldown checks HP losses for up to four seconds after you fire, stopping at your next shot. An incoming direction needs [separate evidence](replay-evidence.md#incoming-fire-and-nearby-rocks) from the shooter's position and projectile. HP lost on the firing tick appears separately. The timing alone cannot identify who fired back.
- **One warning is a reason to revisit a decision.** [Session coaching](insights.md#heuristics) looks for repeated changes across comparable reports. A ranked comparison needs at least four current and five earlier reports for the same tank and mode. Timeline warnings never count against a five-battle drill.
