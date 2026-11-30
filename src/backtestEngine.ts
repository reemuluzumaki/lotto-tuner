import type { Draw, Era } from './games';
import { positionsFor, type OrderMode, type TuneState } from './stats';
import { makeTicket, randomTicket, gannAllowed, type PickConfig, type StateArray, type StateSource, type Ticket } from './picks';
import { makeRng } from './rng';
import { selectGannFromZ, type GannKind } from './makeTopPicks';

export interface BacktestParams {
  era: Era;
  draws: Draw[]; // all draws in the era, ascending
  testFrom: string; // first test date (inclusive) - the analysis window
  testTo: string;
  order: OrderMode;
  tolerance: number;
  lookback: number; // 0 = all prior draws in the era
  minPrior: number;
  ticketsPerDraw: number;
  cfg: PickConfig;
  /** Defaults to cfg.preset. Gann * strategies issue one deterministic ticket per draw (Number-layout crosses). */
  strategy?: BacktestStrategy;
}

export type BacktestStrategy = PickConfig['preset'] | 'gann-sharp' | 'gann-tuned' | 'gann-flat';

const gannKind = (s: string | undefined): GannKind | null =>
  s === 'gann-sharp' || s === 'gann-tuned' || s === 'gann-flat' ? (s.slice(5) as GannKind) : null;

export interface SideResult {
  dist: number[]; // count of tickets by white matches 0..m
  bonusHits: number;
  tickets: number;
  mean: number; // mean white matches per ticket
  drawMeans: number[];
  cum: number[]; // cumulative (draw mean - theoretical mean)
  z: number; // one-sample z of per-draw means vs theory
  p: number; // two-sided
}

export interface BacktestResult {
  testDraws: number;
  firstDate: string | null;
  lastDate: string | null;
  m: number;
  N: number;
  theory: number[]; // hypergeometric P(k)
  theoryMean: number;
  theoryVar: number;
  bonusP: number | null;
  strat: SideResult;
  random: SideResult;
  ms: number;
  relaxed: number;
}

function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  k = Math.min(k, n - k);
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

export function hypergeom(N: number, m: number): number[] {
  const tot = choose(N, m);
  return Array.from({ length: m + 1 }, (_, k) => (choose(m, k) * choose(N - m, m - k)) / tot);
}

const normSf2 = (z: number) => {
  // two-sided p from |z| (Abramowitz-Stegun erfc approximation)
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erfc = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-x * x);
  return Math.min(1, erfc);
};

function side(m: number): SideResult {
  return { dist: new Array(m + 1).fill(0), bonusHits: 0, tickets: 0, mean: 0, drawMeans: [], cum: [], z: 0, p: 1 };
}

function finish(s: SideResult, mu: number) {
  const T = s.drawMeans.length;
  if (!T) return;
  const mean = s.drawMeans.reduce((a, b) => a + b, 0) / T;
  const v = s.drawMeans.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, T - 1);
  s.mean = mean;
  s.z = v > 0 ? (mean - mu) / Math.sqrt(v / T) : 0;
  s.p = normSf2(s.z);
}

function score(t: Ticket, d: Draw, era: Era): [number, boolean] {
  const w = new Set(d.numbers.slice(0, era.whiteCount));
  let k = 0;
  for (const n of t.whites) if (w.has(n)) k++;
  const b = era.bonus ? (era.bonus.from === 'ball' ? d.ball : d.numbers[era.whiteCount]) : undefined;
  return [k, t.bonus !== undefined && t.bonus === b];
}

/** Walk-forward: tuner states at each draw are computed only from the draws before it (sliding counts). */
export function runBacktest(P: BacktestParams): BacktestResult {
  const t0 = performance.now();
  const { era, draws } = P;
  const m = era.whiteCount;
  const N = era.whiteMax;
  const positions = positionsFor(era, P.order);
  const probs = positions.map((pos) => Array.from({ length: pos.max + 1 }, (_, j) => (j ? pos.prob(j) : 0)));
  const counts = positions.map((pos) => new Array(pos.max + 1).fill(0));
  const add = (d: Draw, sgn: number) => positions.forEach((pos, pi) => { for (const v of pos.pick(d)) if (v >= 1 && v <= pos.max) counts[pi][v] += sgn; });
  const theory = hypergeom(N, m);
  const theoryMean = (m * m) / N;
  const theoryVar = theory.reduce((a, p, k) => a + p * (k - theoryMean) ** 2, 0);
  const strat = side(m), rnd = side(m);
  const rngS = makeRng(`${P.cfg.seed}|strategy`), rngR = makeRng(`${P.cfg.seed}|random`);
  const allowed = gannAllowed(era, P.cfg.gann, P.cfg.gannAnchor);
  let lo = 0; // window start index (inclusive) for prior draws
  let relaxed = 0, firstDate: string | null = null, lastDate: string | null = null;
  for (let t = 0; t < draws.length; t++) {
    // window = [lo, t)
    if (P.lookback > 0) while (t - lo > P.lookback) add(draws[lo++], -1);
    const prior = t - lo;
    const d = draws[t];
    if (prior >= P.minPrior && d.date >= P.testFrom && d.date <= P.testTo) {
      const st: StateArray[] = positions.map((pos, pi) => {
        const a: StateArray = new Array(pos.max + 1).fill(null);
        for (let j = 1; j <= pos.max; j++) {
          const p = probs[pi][j];
          if (p <= 0) continue;
          const sd = Math.sqrt(prior * p * (1 - p));
          const z = sd > 0 ? (counts[pi][j] - prior * p) / sd : 0;
          a[j] = (z < -P.tolerance ? 'flat' : z > P.tolerance ? 'sharp' : 'tuned') as TuneState;
        }
        return a;
      });
      const src: StateSource = {
        whites: positions.map((pos, i) => (pos.kind === 'white' ? st[i] : null)).filter((x): x is StateArray => !!x),
        pool: st[positions.findIndex((p) => p.kind === 'pooled')],
        bonus: positions.findIndex((p) => p.kind === 'bonus') >= 0 ? st[positions.findIndex((p) => p.kind === 'bonus')] : null,
      };
      let sumS = 0, sumR = 0, nS = 0, nR = 0;
      const gk = gannKind(P.strategy ?? P.cfg.preset);
      if (gk) {
        const zOf = (pi: number) => {
          const z = new Array(positions[pi].max + 1).fill(NaN);
          for (let j = 1; j <= positions[pi].max; j++) {
            const p = probs[pi][j];
            if (p <= 0) continue;
            const sd = Math.sqrt(prior * p * (1 - p));
            z[j] = sd > 0 ? (counts[pi][j] - prior * p) / sd : 0;
          }
          return z;
        };
        const whiteIdx = positions.map((pos, i) => (pos.kind === 'white' ? i : -1)).filter((i) => i >= 0);
        const poolIdx = positions.findIndex((p) => p.kind === 'pooled');
        const bonusIdx = positions.findIndex((p) => p.kind === 'bonus');
        const g = selectGannFromZ(gk, {
          whiteMax: N,
          whiteCount: m,
          whiteZ: whiteIdx.map(zOf),
          poolZ: zOf(poolIdx),
          bonusMax: era.bonus?.max,
          bonusZ: bonusIdx >= 0 ? zOf(bonusIdx) : undefined,
          tolerance: P.tolerance,
        });
        const ts: Ticket = {
          whites: g.whites.map((x) => x.n),
          whiteStates: g.whites.map((x) => x.state),
          bonus: g.bonus?.n,
          bonusState: g.bonus?.state,
          relaxed: g.fallbackBalls.length,
        };
        relaxed += ts.relaxed;
        const [ms, bs] = score(ts, d, era);
        strat.dist[ms]++; strat.tickets++; if (bs) strat.bonusHits++; sumS += ms; nS += 1;
        for (let k = 0; k < P.ticketsPerDraw; k++) {
          const tr = randomTicket(rngR, era);
          const [mr, br] = score(tr, d, era);
          rnd.dist[mr]++; rnd.tickets++; if (br) rnd.bonusHits++; sumR += mr; nR += 1;
        }
      } else {
        for (let k = 0; k < P.ticketsPerDraw; k++) {
          const ts = P.cfg.preset === 'random' ? randomTicket(rngS, era) : makeTicket(rngS, src, P.cfg, era, allowed);
          relaxed += ts.relaxed;
          const [ms, bs] = score(ts, d, era);
          strat.dist[ms]++; strat.tickets++; if (bs) strat.bonusHits++; sumS += ms; nS += 1;
          const tr = randomTicket(rngR, era);
          const [mr, br] = score(tr, d, era);
          rnd.dist[mr]++; rnd.tickets++; if (br) rnd.bonusHits++; sumR += mr; nR += 1;
        }
      }
      const ds = sumS / nS, dr = sumR / nR;
      strat.drawMeans.push(ds); rnd.drawMeans.push(dr);
      strat.cum.push((strat.cum.at(-1) ?? 0) + ds - theoryMean);
      rnd.cum.push((rnd.cum.at(-1) ?? 0) + dr - theoryMean);
      firstDate ??= d.date; lastDate = d.date;
    }
    add(d, +1);
  }
  finish(strat, theoryMean);
  finish(rnd, theoryMean);
  return {
    testDraws: strat.drawMeans.length, firstDate, lastDate, m, N, theory, theoryMean, theoryVar,
    bonusP: era.bonus ? 1 / era.bonus.max : null, strat, random: rnd, ms: performance.now() - t0, relaxed,
  };
}
