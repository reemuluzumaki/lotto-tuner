import type { Era } from './games';
import type { PositionStats, TuneState } from './stats';
import { crossOf, gridSize, partners, spiral } from './gann';
import { randInt, shuffle, type Rng } from './rng';

export type StateRule = TuneState | 'any';
export type Preset = 'sharp' | 'flat' | 'tuned' | 'mix' | 'random';
export type GannFilter = 'none' | 'cardinal' | 'ordinal' | 'cross' | 'partners';

export interface PickConfig {
  preset: Preset;
  mix: { sharp: number; tuned: number; flat: number };
  scope: 'ball' | 'pool';
  bonusRule: StateRule;
  gann: GannFilter;
  gannAnchor: number;
  tickets: number;
  seed: string;
}

export const DEFAULT_PICK: PickConfig = {
  preset: 'sharp',
  mix: { sharp: 2, tuned: 2, flat: 1 },
  scope: 'ball',
  bonusRule: 'sharp',
  gann: 'none',
  gannAnchor: 1,
  tickets: 5,
  seed: 'lotto-tuner',
};

/** state[n] for n = 1..max; null where the number cannot occur in that position. */
export type StateArray = (TuneState | null)[];

export interface StateSource {
  whites: StateArray[]; // one per white ball position (in the current draw/sorted order)
  pool: StateArray; // pooled white-ball states
  bonus: StateArray | null;
}

export interface Ticket {
  whites: number[]; // ball order in 'ball' scope, ascending in 'pool' scope
  whiteStates: TuneState[];
  bonus?: number;
  bonusState?: TuneState;
  relaxed: number; // how many slots had to fall back to a looser rule
}

export function sourceFromStats(all: PositionStats[]): StateSource {
  const toArr = (s: PositionStats): StateArray => {
    const a: StateArray = new Array(s.pos.max + 1).fill(null);
    for (const x of s.numbers) a[x.n] = x.state;
    return a;
  };
  return {
    whites: all.filter((s) => s.pos.kind === 'white').map(toArr),
    pool: toArr(all.find((s) => s.pos.kind === 'pooled')!),
    bonus: all.find((s) => s.pos.kind === 'bonus') ? toArr(all.find((s) => s.pos.kind === 'bonus')!) : null,
  };
}

/** Whites allowed by the Gann filter (Number layout: number n sits at spiral position n of the pool's grid). */
export function gannAllowed(era: Era, filter: GannFilter, anchor: number): Set<number> | null {
  if (filter === 'none') return null;
  const N = era.whiteMax;
  if (filter === 'partners') return new Set(partners(Math.min(Math.max(1, anchor), N), N, () => true).map((p) => p.p));
  const pts = spiral(gridSize(N));
  const ok = new Set<number>();
  for (let n = 1; n <= N; n++) {
    const c = crossOf(pts[n - 1]);
    if (c === 'center' || (filter === 'cross' ? c !== 'off' : c === filter)) ok.add(n);
  }
  return ok;
}

export function whiteRules(cfg: PickConfig, m: number): StateRule[] {
  if (cfg.preset === 'random') return new Array(m).fill('any');
  if (cfg.preset !== 'mix') return new Array(m).fill(cfg.preset);
  const r: StateRule[] = [];
  (['sharp', 'tuned', 'flat'] as const).forEach((s) => {
    for (let i = 0; i < cfg.mix[s] && r.length < m; i++) r.push(s);
  });
  while (r.length < m) r.push('any');
  return r;
}

function pickFrom(rng: Rng, states: StateArray, rule: StateRule, allowed: Set<number> | null, used: Set<number>): number | null {
  const cand: number[] = [];
  for (let n = 1; n < states.length; n++) {
    const st = states[n];
    if (st === null || used.has(n)) continue;
    if (rule !== 'any' && st !== rule) continue;
    if (allowed && !allowed.has(n)) continue;
    cand.push(n);
  }
  return cand.length ? cand[randInt(rng, cand.length)] : null;
}

export function makeTicket(rng: Rng, src: StateSource, cfg: PickConfig, era: Era, allowed: Set<number> | null): Ticket {
  const m = era.whiteCount;
  const rules = shuffle(rng, whiteRules(cfg, m));
  const used = new Set<number>();
  const whites: number[] = [];
  const whiteStates: TuneState[] = [];
  let relaxed = 0;
  for (let i = 0; i < m; i++) {
    const states = cfg.scope === 'ball' ? src.whites[i] : src.pool;
    // fall back step by step: drop the state rule, then the Gann filter, then the ball position
    let n = pickFrom(rng, states, rules[i], allowed, used);
    if (n === null) { relaxed++; n = pickFrom(rng, states, 'any', allowed, used); }
    if (n === null) n = pickFrom(rng, states, 'any', null, used);
    if (n === null) n = pickFrom(rng, src.pool, 'any', null, used)!;
    used.add(n);
    whites.push(n);
    whiteStates.push((states[n] ?? src.pool[n] ?? 'tuned') as TuneState);
  }
  if (cfg.scope === 'pool') {
    const order = whites.map((n, i) => [n, whiteStates[i]] as const).sort((a, b) => a[0] - b[0]);
    order.forEach(([n, s], i) => { whites[i] = n; whiteStates[i] = s; });
  }
  const t: Ticket = { whites, whiteStates, relaxed };
  if (src.bonus) {
    let b = pickFrom(rng, src.bonus, cfg.bonusRule, null, new Set());
    if (b === null) { t.relaxed++; b = pickFrom(rng, src.bonus, 'any', null, new Set())!; }
    t.bonus = b;
    t.bonusState = src.bonus[b] as TuneState;
  }
  return t;
}

export function randomTicket(rng: Rng, era: Era): Ticket {
  const used = new Set<number>();
  const whites: number[] = [];
  while (whites.length < era.whiteCount) {
    const n = 1 + randInt(rng, era.whiteMax);
    if (!used.has(n)) { used.add(n); whites.push(n); }
  }
  whites.sort((a, b) => a - b);
  const t: Ticket = { whites, whiteStates: whites.map(() => 'tuned'), relaxed: 0 };
  if (era.bonus) t.bonus = 1 + randInt(rng, era.bonus.max);
  return t;
}
