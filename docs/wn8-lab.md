# WN8 / WNX lab

[Documentation](README.md) · [WNX](#wnx) · [WN8](#wn8) · [Simulation limits](#simulation-limits) · [Follow a drill](player-guide.md#following-a-drill)

Open **Coach → WN8 / WNX lab**. Choose WN8 or WNX, a period, a tank and either **This tank only** or **All rated tanks**. The report uses local Random Battles. The first selector follows the same session boundaries or local calendar days as Session. The tank menu lists vehicles in that period. A tank needs a full report and a valid reference row for the chosen rating to be selectable.

The model starts at **Next 5**. The forecast selector also offers longer blocks and **Change past**. A change to the sample, including a corrected report, can reset edited inputs. The lab displays a notice when that happens.

**Change past** replaces the selected tank’s results inside the sample. To test 300 more average damage, click **+300** on the damage row. **Next 5**, **Next 10** and **Next 20** keep the sample and append a new block on that tank. The selected period stays fixed during the calculation, even if a real session could end before the next five battles.

Enter damage and, in WNX mode, assistance per battle. Enter frags and newly spotted enemies as totals for the edited block. WN8 also uses total defence points and wins. Future defaults scale the selected tank’s observed rates to the chosen length and round event counts to integers. For example, five games at a historical 50% win rate start at three wins. As a result the initial projection may already differ from the current rating.

## Reading the result

- **Current** uses complete local reports with matching XVM or Tomato.gg values. Reconstructed counters, estimates and pending rows are excluded. Compare with Session using full reports only. A partial match is identified by the number of rated reports, the vehicle selector and the list of missing matches in all-tank mode.
- **Projected** uses all edited inputs together. Each gain on the right tests only the indicated increase from those inputs. The largest gain depends on the size of each trial. Damage limits the value of frags and spotting, so gains cannot be added. If an input drops below its starting value, the lab reruns the scenario with all such inputs restored to show the trade-off.
- **Check the calculation** compares actual and expected totals for each scope. Results are rounded to the nearest point after combining all eligible tanks.
- **Train for 5 battles** proposes a damage threshold for individual battles. Passing four attempts does not establish that the simulated average was reached. Four results of 2,400 and one zero average 1,920. Use the completed set’s damage and assist figures to check the outcome. A longer forecast still starts a five-battle drill.

## WNX

Hulldown uses [Tomato.gg’s implementation and color scale](https://tomato.gg/wnx) and [full-precision per-tank values](https://api.tomato.gg/api/wnx/wnx-expected-values.json). The numerator is total damage plus 0.67 times assisted damage. The denominator combines the matching expected totals in the same proportions. The resulting ratio limits the contributions of frags and spotting. Wins, defence and the map have no effect. Averaging the individual ratings would lose the nonlinear scaling.

A star identifies a value based on a row marked as a fallback by Tomato.gg. A missing vehicle ID, an ambiguous match or missing input reduces coverage. For artillery, WNX needs the recorded stun assistance, including an explicit zero. This stays separate from radio and tracking counters. A full rescan can recover it from an original replay. Older garage reports and counter estimates may lack that measurement.

Use the same tanks, dates and battle counts when comparing with Tomato.gg. Hulldown uses local calendar dates and the available reports. Session totals can also use reconciled counters. A counter spanning a date boundary cannot be split reliably. Career WNX uses WG tank totals. Historical career points that only contain the former assisted score remain blank for WNX.

## WN8

The [WN8 developers’ formula](https://koreanrandom.com/forum/topic/81531-wn8-a-detailed-article-about-the-rating-and-its-formula-from-its-developers/) specifies the ratios, normalization, caps and weights. [`calculateWn8`](../src/shared/utils/wn8.ts) implements these steps. Meeting all five expectations produces exactly **1,565**. Damage controls the ceilings for corrected frags, spots and defence. The win term contributes at most 261 points.

[XVM’s Wargaming table](https://modxvm.com/en/wn8-expected-values/) supplies the five per-tank expectations. The [Wargaming client](../src/main/services/wargaming.ts) reads the [publisher-specific feed](https://modxvm.com/en/news/important-update-separating-wargaming-and-lesta-statistics/) and converts percentages to fractions once. Multiplication by battle count converts the fraction to expected wins. The app combines actual and expected totals across tanks before calculating a single rating. A new XVM snapshot can change a historical rating even if no reports changed.

## Simulation limits

The lab reads both reference tables and local vehicle lookups without refreshing them. It displays the reference timestamp. Missing, ambiguous or nonpositive denominators disable simulation for the affected tank. No approximate rating is substituted. IPC returns one aggregate per vehicle, independent of pagination. Adjusting inputs runs locally in the renderer and reuses the unchanged totals.

With other inputs fixed, corrected terms and their products are nonnegative and nondecreasing in damage. A binary search on integer average damage finds the first rounded rating at or above the target. It rechecks that candidate and the preceding integer if there is one. The simulation rounds the block’s total direct damage once, retaining the original unrounded average internally until edited.

The lab permits up to 15,000 average damage or assistance, 15 frags, 15 spots, 100 defence points and one win per battle. An exceptional higher observed damage or defence value is retained. These are exploration bounds. Combinations within them may be implausible in a real match. A requirement above twice both the selected tank’s observed average damage and its per-tank expectation is labeled extreme. The same double-baseline check flags unusually high frag, spotting and defence counts, but only above four frags, six spots or ten defence points per battle respectively. These floors allow small samples with a burst of activity. The guard limits drill suggestions and carries no probability estimate. A target above the rating attainable at the damage limit is out of reach only for the current assumptions.

## Worked example

Suppose a tank's expected averages are 1,000 damage, one frag, one spot and half a defence point per battle, with a 50% win rate. If your results over 10 battles match those expectations exactly, **Current** shows 1,565 WN8.

In **Change past**, increase only average damage to 1,300. **Projected** rises to **2,023**. The damage correction increases by 0.30 / 0.78. With all other corrected ratios still equal to one, the raw increase is (980 + 210) × 0.30 / 0.78.

Run `npm test -- src/__tests__/wn8.test.ts src/__tests__/wnx.test.ts src/__tests__/wn8-lab.test.ts src/__tests__/wn8-lab-sql.test.ts` to check calibration, horizons, nonlinear caps, mixed tanks, neighboring damage values, partial coverage and offline SQLite reads.
