import type { Draw, Era } from './games';

export type OrderMode = 'draw' | 'sorted';
export type TuneState = 'flat' | 'tuned' | 'sharp';

export interface Position {
  key: string;
  label: string;
  short: string;
  max: number;
  /** probability that number j (1..max) lands in this position in a single draw */
  prob: (j: number) => number;
  pick: (d: Draw) => number[];
  kind: 'white' | 'bonus' | 'pooled';
}

export interface NumberStat {
  n: number;
  count: number;
  expected: number;
  sd: number;
  z: number;
  pct: number;
  cents: number;
  state: TuneState;
  lastSeenAgo: number | null; // draws since last hit (0 = latest draw)
  lastSeenDate: string | null;
}

export interface PositionStats {
  pos: Position;
  draws: number;
  numbers: NumberStat[]; // sorted by count desc
  chi2: number;
  df: number;
  pValue: number;
  counts: { flat: number; tuned: number; sharp: number };
}

/** Full-scale of the tuner face: ±FULL_SCALE_SD standard deviations = ±50 cents. */
export const FULL_SCALE_SD = 3;
export const zToCents = (z: number) => Math.max(-50, Math.min(50, (z / FULL_SCALE_SD) * 50));

function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  k = Math.min(k, n - k);
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

const whites = (d: Draw, e: Era) => d.numbers.slice(0, e.whiteCount);
const bonusOf = (d: Draw, e: Era): number | undefined =>
  e.bonus?.from === 'ball' ? d.ball : e.bonus?.from === 'lastNumber' ? d.numbers[e.whiteCount] : undefined;

export function positionsFor(era: Era, mode: OrderMode): Position[] {
  const m = era.whiteCount;
  const N = era.whiteMax;
  const total = choose(N, m);
  const out: Position[] = [];
  for (let i = 0; i < m; i++) {
    const k = i + 1;
    out.push({
      key: `w${i}`,
      label: mode === 'draw' ? `Ball ${k}` : `Ball ${k} (${ordinal(k)} lowest)`,
      short: `B${k}`,
      max: N,
      kind: 'white',
      // draw order: every number equally likely in every slot => 1/N.
      // sorted: exact order-statistic distribution for drawing m of N without replacement.
      prob: mode === 'draw' ? () => 1 / N : (j) => (choose(j - 1, k - 1) * choose(N - j, m - k)) / total,
      pick: mode === 'draw' ? (d) => [whites(d, era)[i]] : (d) => [[...whites(d, era)].sort((a, b) => a - b)[i]],
    });
  }
  if (era.bonus) {
    const b = era.bonus;
    out.push({
      key: 'bonus',
      label: b.label,
      short: b.short,
      max: b.max,
      kind: 'bonus',
      prob: () => 1 / b.max,
      pick: (d) => {
        const v = bonusOf(d, era);
        return v ? [v] : [];
      },
    });
  }
  out.push({
    key: 'all',
    label: 'All white balls (pooled)',
    short: 'ALL',
    max: N,
    kind: 'pooled',
    prob: () => m / N, // chance a given number appears anywhere in one draw
    pick: (d) => whites(d, era),
  });
  return out;
}

function ordinal(k: number) {
  return k === 1 ? '1st' : k === 2 ? '2nd' : k === 3 ? '3rd' : `${k}th`;
}

export function computeStats(pos: Position, draws: Draw[], toleranceSd: number): PositionStats {
  const n = draws.length;
  const counts = new Array(pos.max + 1).fill(0);
  const lastIdx = new Array(pos.max + 1).fill(-1);
  draws.forEach((d, idx) => {
    for (const v of pos.pick(d)) {
      if (v >= 1 && v <= pos.max) {
        counts[v]++;
        lastIdx[v] = idx;
      }
    }
  });
  const numbers: NumberStat[] = [];
  let chi2 = 0;
  let cells = 0;
  for (let j = 1; j <= pos.max; j++) {
    const p = pos.prob(j);
    if (p <= 0) continue; // impossible in this position (sorted mode)
    const expected = n * p;
    const sd = Math.sqrt(n * p * (1 - p));
    const z = sd > 0 ? (counts[j] - expected) / sd : 0;
    const pct = expected > 0 ? ((counts[j] - expected) / expected) * 100 : 0;
    const state: TuneState = z < -toleranceSd ? 'flat' : z > toleranceSd ? 'sharp' : 'tuned';
    if (expected > 0) {
      chi2 += (counts[j] - expected) ** 2 / expected;
      cells++;
    }
    numbers.push({
      n: j,
      count: counts[j],
      expected,
      sd,
      z,
      pct,
      cents: zToCents(z),
      state,
      lastSeenAgo: lastIdx[j] >= 0 ? n - 1 - lastIdx[j] : null,
      lastSeenDate: lastIdx[j] >= 0 ? draws[lastIdx[j]].date : null,
    });
  }
  numbers.sort((a, b) => b.count - a.count || b.z - a.z || a.n - b.n);
  // Pooled counts are not independent multinomial cells, so the χ² there is indicative only.
  const df = Math.max(1, cells - 1);
  return {
    pos,
    draws: n,
    numbers,
    chi2,
    df,
    pValue: chi2Survival(chi2, df),
    counts: {
      flat: numbers.filter((x) => x.state === 'flat').length,
      tuned: numbers.filter((x) => x.state === 'tuned').length,
      sharp: numbers.filter((x) => x.state === 'sharp').length,
    },
  };
}

// Upper-tail χ² probability via the regularized incomplete gamma function.
function chi2Survival(x: number, k: number): number {
  if (x <= 0) return 1;
  return 1 - gammaP(k / 2, x / 2);
}
function gammaP(a: number, x: number): number {
  const gln = lgamma(a);
  if (x < a + 1) {
    let sum = 1 / a, del = sum, ap = a;
    for (let i = 0; i < 500; i++) {
      ap++;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-12) break;
    }
    return sum * Math.exp(-x + a * Math.log(x) - gln);
  }
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c;
    if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-12) break;
  }
  return 1 - Math.exp(-x + a * Math.log(x) - gln) * h;
}
function lgamma(z: number): number {
  const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let x = z, y = z, tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (const c of g) ser += c / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}
