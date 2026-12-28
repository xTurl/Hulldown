/** Tomato.gg, https://tomato.gg/wnx → Implementation. Keep full precision until the final score. */
export interface WnxExpected {
  expDmg: number;
  expFrag: number;
  expSpot: number;
  expAssist: number;
  fallback?: boolean;
}

export interface WnxTotals {
  battles: number;
  damage: number;
  assist: number;
  kills: number;
  spotted: number;
}

export function validWnx(row?: WnxExpected): row is WnxExpected {
  return !!row && [row.expDmg, row.expFrag, row.expSpot].every(n => Number.isFinite(n) && n > 0) &&
    Number.isFinite(row.expAssist) && row.expAssist >= 0;
}

type Group = { totals: WnxTotals; wnxTotals?: WnxTotals; wnxExpected?: WnxExpected };
interface WnxInputs {
  sums: WnxTotals;
  expectedTotals: WnxExpected;
  fallbackBattles: number;
}

export function wnxInputs(groups: Group[], fixed?: WnxInputs): WnxInputs {
  const sums = fixed ? { ...fixed.sums } : { battles: 0, damage: 0, assist: 0, kills: 0, spotted: 0 };
  const expectedTotals = fixed ? { ...fixed.expectedTotals } : { expDmg: 0, expFrag: 0, expSpot: 0, expAssist: 0 };
  let fallbackBattles = fixed?.fallbackBattles ?? 0;
  for (const { totals, wnxTotals, wnxExpected: e } of groups) {
    const t = wnxTotals ?? totals;
    if (!validWnx(e) || !Number.isSafeInteger(t.battles) || t.battles <= 0 ||
        ![t.damage, t.assist, t.kills, t.spotted].every(v => Number.isFinite(v) && v >= 0)) continue;
    sums.battles += t.battles;
    sums.damage += t.damage;
    sums.assist += t.assist;
    sums.kills += t.kills;
    sums.spotted += t.spotted;
    expectedTotals.expDmg += t.battles * e.expDmg;
    expectedTotals.expFrag += t.battles * e.expFrag;
    expectedTotals.expSpot += t.battles * e.expSpot;
    expectedTotals.expAssist += t.battles * e.expAssist;
    if (e.fallback) fallbackBattles += t.battles;
  }
  return { sums, expectedTotals, fallbackBattles };
}

export function wnxScore({ sums: t, expectedTotals: e }: WnxInputs): number | null {
  if (!t.battles || !validWnx(e)) return null;
  const ratio = (t.damage + 0.67 * t.assist) / (e.expDmg + 0.67 * e.expAssist);
  // Tomato takes the smaller of r−.22 and (r−.22)/.78, then clamps at zero.
  const damage = Math.max(0, ratio - 0.22);
  const frags = Math.max(0, Math.min(damage + 0.4, (t.kills / e.expFrag - 0.12) / 0.88));
  const spots = Math.max(0, Math.min(damage + 0.2, (t.spotted / e.expSpot - 0.38) / 0.62));
  const raw = 750 * damage + 200 * frags + 50 * spots;
  const score = Math.round(raw * (raw / 1000) ** 0.45 * 1.65);
  return Number.isSafeInteger(score) ? score : null;
}

export function calculateWnx(totals: WnxTotals, wnxExpected?: WnxExpected) {
  return wnxScore(wnxInputs([{ totals, wnxExpected }]));
}

export function aggregateWnx(groups: Group[]) {
  const inputs = wnxInputs(groups);
  return { wnx: wnxScore(inputs), wnxRated: inputs.sums.battles, wnxFallback: inputs.fallbackBattles };
}

// Tomato.gg Color Scale, 100 rows, WNX column (2026-12-27). Themes adapt foreground contrast.
const scale: [number, string][] = [
  [21, '#981f1f'], [26, '#9d2120'], [33, '#a12321'], [43, '#a52522'], [56, '#a52522'],
  [71, '#a92723'], [87, '#ae2924'], [104, '#b22b24'], [122, '#b22d24'], [142, '#b63125'],
  [163, '#b63425'], [185, '#b63925'], [209, '#b73f24'], [233, '#b54621'], [258, '#b54e1c'],
  [285, '#b45718'], [312, '#ae5d13'], [340, '#ac6411'], [369, '#a4650e'], [398, '#a0680d'],
  [428, '#9d6a0c'], [459, '#996b0b'], [490, '#996e0a'], [521, '#956f09'], [553, '#916e08'],
  [585, '#8d6e07'], [617, '#886e07'], [649, '#887207'], [682, '#837207'], [715, '#837707'],
  [748, '#7e7707'], [781, '#787707'], [814, '#767807'], [848, '#717807'], [882, '#707d08'],
  [916, '#6a7c09'], [950, '#657c09'], [983, '#5f7b09'], [1018, '#5c7f0a'], [1052, '#547f0b'],
  [1087, '#50830c'], [1122, '#47820d'], [1157, '#3e810e'], [1192, '#35800f'], [1227, '#2b7f10'],
  [1263, '#217e11'], [1299, '#177c13'], [1335, '#137c19'], [1372, '#157a25'], [1408, '#157930'],
  [1446, '#16793b'], [1483, '#177844'], [1521, '#187c50'], [1559, '#187b5a'], [1598, '#198068'],
  [1637, '#198073'], [1676, '#19807d'], [1716, '#1b8088'], [1756, '#1d798c'], [1797, '#1d7390'],
  [1839, '#1d6a90'], [1881, '#1e6594'], [1923, '#1f6198'], [1967, '#215e9c'], [2011, '#225ca0'],
  [2055, '#235aa4'], [2100, '#2559a7'], [2147, '#2659ab'], [2194, '#2858af'], [2242, '#2958b3'],
  [2290, '#2b57b6'], [2338, '#2d55b9'], [2389, '#2d51b9'], [2440, '#2e4cb8'], [2492, '#2f46bc'],
  [2545, '#2e3cb8'], [2599, '#2f32b6'], [2653, '#382fb1'], [2710, '#412da9'], [2767, '#4b2da4'],
  [2827, '#502b9c'], [2884, '#542a98'], [2945, '#562994'], [3007, '#54258d'], [3070, '#532489'],
  [3136, '#4f2182'], [3203, '#4d207e'], [3271, '#491c78'], [3345, '#471a74'], [3417, '#461872'],
  [3490, '#43166a'], [3569, '#421467'], [3652, '#411264'], [3743, '#3d0f5c'], [3844, '#3c0d59'],
  [3955, '#3b0c55'], [4083, '#360a4d'], [4224, '#350949'], [4402, '#330844'], [4720, '#310740'],
];

export function getWnxColor(score: number) {
  return (scale.findLast(([min]) => score >= min) ?? scale[0])[1];
}
