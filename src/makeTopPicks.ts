// Deterministic "Top 3" tickets for a game. No randomness: the same draws and
// settings always produce the same tickets (they only change when a new draw is added).
import type { Draw, Era, GameId } from './games';
import { gapStats } from './gapStats';
import { computeStats, positionsFor, type NumberStat, type OrderMode, type PositionStats, type TuneState } from './stats';
import { crossCandidates, crossOfNumber, crossStrength, partners, type Cross } from './gann';

export const TOP_PICK_TOLERANCE = 1;
export const TOP_PICK_ORDER: OrderMode = 'draw';

export interface TopPickNumber {
  n: number;
  state: TuneState;
  z: number;
  gapZ?: number;
  /** Number-layout Square of 9 cell; only set on Gann picks. Centre is marked as cardinal. */
  cross?: 'cardinal' | 'ordinal';
  /** True when this white was taken from remaining pooled candidates because the ball had no unused cross number left. */
  fallback?: boolean;
}

export type TopPickId = 'sharp' | 'mix' | 'overdue' | 'gann-sharp' | 'gann-tuned' | 'gann-flat';
export type TopPickGroup = 'frequency' | 'gann';
export type GannKind = 'sharp' | 'tuned' | 'flat';

export interface TopPick {
  id: TopPickId;
  label: string;
  group: TopPickGroup;
  whites: TopPickNumber[]; // always stored in ascending order
  bonus?: TopPickNumber;
  rationale: string;
}

export interface GameTopPicks {
  game: GameId;
  name: string;
  eraId: string;
  eraLabel: string;
  order: OrderMode;
  tolerance: number;
  window: 'whole-era';
  draws: number;
  asOf: string; // YYYY-MM-DD of the newest draw used
  picks: TopPick[]; // frequency picks (#1–#3)
  gannPicks: TopPick[]; // Gann Square of 9 picks (#4–#6)
  gannCandidates: { whites: number; bonus: number | null; whiteMax: number; bonusMax: number | null };
}

const byZDesc = (a: NumberStat, b: NumberStat) => b.z - a.z || a.n - b.n;
const byAbsZ = (a: NumberStat, b: NumberStat) => Math.abs(a.z) - Math.abs(b.z) || a.n - b.n;
const byZAsc = (a: NumberStat, b: NumberStat) => a.z - b.z || a.n - b.n;

function takeFirst(nums: NumberStat[], used: Set<number>, cmp: (a: NumberStat, b: NumberStat) => number): NumberStat | null {
  const avail = nums.filter((x) => !used.has(x.n)).sort(cmp);
  return avail[0] ?? null;
}

/** Even sharp/tuned/flat split; leftover slots go to sharp, then tuned (5 whites → 2/2/1). */
export function mixCounts(m: number): { sharp: number; tuned: number; flat: number } {
  const base = Math.floor(m / 3);
  const r = m - base * 3;
  return { sharp: base + (r > 0 ? 1 : 0), tuned: base + (r > 1 ? 1 : 0), flat: base };
}

function takeBucket(nums: NumberStat[], used: Set<number>, count: number, prefer: TuneState, cmp: (a: NumberStat, b: NumberStat) => number): NumberStat[] {
  const pref = nums.filter((x) => !used.has(x.n) && x.state === prefer).sort(cmp);
  const rest = nums.filter((x) => !used.has(x.n) && x.state !== prefer).sort(cmp);
  const out: NumberStat[] = [];
  for (const x of [...pref, ...rest]) {
    if (out.length >= count) break;
    used.add(x.n);
    out.push(x);
  }
  return out;
}

function asNum(x: NumberStat, gapZ?: number): TopPickNumber {
  return { n: x.n, state: x.state, z: +x.z.toFixed(3), gapZ: gapZ !== undefined ? +gapZ.toFixed(3) : undefined };
}

function sortWhites(xs: TopPickNumber[]): TopPickNumber[] {
  return [...xs].sort((a, b) => a.n - b.n);
}

const fmtZ = (z: number) => `${z >= 0 ? '+' : '−'}${Math.abs(z).toFixed(2)}σ`;

function pickPerBall(whiteStats: PositionStats[], used: Set<number>, choose: (st: PositionStats, used: Set<number>) => NumberStat | null): TopPickNumber[] {
  const out: TopPickNumber[] = [];
  for (const st of whiteStats) {
    const x = choose(st, used);
    if (!x) continue;
    used.add(x.n);
    out.push(asNum(x));
  }
  return sortWhites(out);
}

export function makeGameTopPicks(args: {
  game: GameId;
  name: string;
  era: Era;
  draws: Draw[];
  /** Defaults: draw order, ±1σ. */
  order?: OrderMode;
  tolerance?: number;
}): GameTopPicks | null {
  const { game, name, era, draws } = args;
  const order = args.order ?? TOP_PICK_ORDER;
  const tolerance = args.tolerance ?? TOP_PICK_TOLERANCE;
  if (!draws.length) return null;
  const positions = positionsFor(era, order);
  const all = positions.map((p) => computeStats(p, draws, tolerance));
  const whiteStats = all.filter((s) => s.pos.kind === 'white');
  const pooled = all.find((s) => s.pos.kind === 'pooled')!;
  const bonusSt = all.find((s) => s.pos.kind === 'bonus');
  const m = era.whiteCount;

  // #1 Sharp: hottest unused number on each ball (highest frequency z). Bonus: hottest Mega/Bonus.
  const sharpUsed = new Set<number>();
  const sharpWhites = pickPerBall(whiteStats, sharpUsed, (st, used) => takeFirst(st.numbers, used, byZDesc));
  const sharpBonus = bonusSt ? takeFirst(bonusSt.numbers, new Set(), byZDesc) : null;

  // #2 Balanced mix: even sharp/tuned/flat split from the pooled whites (not per-ball).
  const need = mixCounts(m);
  const mixUsed = new Set<number>();
  const mixPicked = [
    ...takeBucket(pooled.numbers, mixUsed, need.sharp, 'sharp', byZDesc),
    ...takeBucket(pooled.numbers, mixUsed, need.tuned, 'tuned', byAbsZ),
    ...takeBucket(pooled.numbers, mixUsed, need.flat, 'flat', byZAsc),
  ];
  const mixWhites = sortWhites(mixPicked.map((x) => asNum(x)));
  const mixBonus = bonusSt ? takeFirst(bonusSt.numbers, new Set(), byAbsZ) : null; // most in-tune Mega/Bonus

  // #3 Overdue/flat: largest gap z on each ball (ties go to the flatter frequency z, then lower n). Bonus: most overdue Mega/Bonus.
  const overdueWhites: TopPickNumber[] = [];
  {
    const used = new Set<number>();
    for (const st of whiteStats) {
      const gaps = gapStats(st.pos, draws);
      const ranked = st.numbers
        .map((x) => ({ x, g: gaps.get(x.n)! }))
        .filter((r) => r.g)
        .sort((a, b) => b.g.z - a.g.z || a.x.z - b.x.z || a.x.n - b.x.n);
      const hit = ranked.find((r) => !used.has(r.x.n));
      if (!hit) continue;
      used.add(hit.x.n);
      overdueWhites.push(asNum(hit.x, hit.g.z));
    }
  }
  const overdueWhitesSorted = sortWhites(overdueWhites);
  let overdueBonus: TopPickNumber | undefined;
  if (bonusSt) {
    const gaps = gapStats(bonusSt.pos, draws);
    const ranked = bonusSt.numbers
      .map((x) => ({ x, g: gaps.get(x.n)! }))
      .filter((r) => r.g)
      .sort((a, b) => b.g.z - a.g.z || a.x.z - b.x.z || a.x.n - b.x.n);
    if (ranked[0]) overdueBonus = asNum(ranked[0].x, ranked[0].g.z);
  }

  const bonusName = era.bonus?.label ?? 'Bonus';
  const gannBuilt = buildGannPicks(whiteStats, pooled, bonusSt, era, tolerance, bonusName);
  const picks: TopPick[] = [
    {
      id: 'sharp',
      label: '#1 Sharp',
      group: 'frequency',
      whites: sharpWhites,
      bonus: sharpBonus ? asNum(sharpBonus) : undefined,
      rationale: `Hottest unused number on each ball by frequency z, then sorted${sharpBonus ? `; ${bonusName} is the hottest (${sharpBonus.n}, ${fmtZ(sharpBonus.z)})` : ''}.`,
    },
    {
      id: 'mix',
      label: '#2 Balanced mix',
      group: 'frequency',
      whites: mixWhites,
      bonus: mixBonus ? asNum(mixBonus) : undefined,
      rationale: `${need.sharp} sharp + ${need.tuned} tuned + ${need.flat} flat from the pooled whites (sharpest, then most in-tune, then flattest)${mixBonus ? `; ${bonusName} is the most in-tune (${mixBonus.n}, ${fmtZ(mixBonus.z)})` : ''}.`,
    },
    {
      id: 'overdue',
      label: '#3 Overdue/flat',
      group: 'frequency',
      whites: overdueWhitesSorted,
      bonus: overdueBonus,
      rationale: `Most overdue unused number on each ball by gap z (ties go to the flatter frequency z), then sorted${overdueBonus ? `; ${bonusName} is the most overdue (${overdueBonus.n}, gap ${fmtZ(overdueBonus.gapZ ?? 0)})` : ''}.`,
    },
  ];

  return {
    game,
    name,
    eraId: era.id,
    eraLabel: era.label,
    order,
    tolerance,
    window: 'whole-era',
    draws: draws.length,
    asOf: draws[draws.length - 1].date,
    picks,
    gannPicks: gannBuilt.picks,
    gannCandidates: gannBuilt.candidates,
  };
}


const markCross = (c: Cross): 'cardinal' | 'ordinal' | undefined =>
  c === 'off' ? undefined : c === 'ordinal' ? 'ordinal' : 'cardinal';

function zOf(nums: NumberStat[]): Map<number, NumberStat> {
  return new Map(nums.map((x) => [x.n, x]));
}

/** Sort: primary metric, then cardinal (incl. centre) over ordinal, then harmonic partner of `hot`, then lower n. */
function gannOrder(kind: GannKind, hotPartners: Set<number>, getZ: (n: number) => number, getCross: (n: number) => Cross) {
  return (a: number, b: number) => {
    const za = getZ(a), zb = getZ(b);
    if (kind === 'sharp' && zb !== za) return zb - za;
    if (kind === 'flat' && za !== zb) return za - zb;
    if (kind === 'tuned' && Math.abs(za) !== Math.abs(zb)) return Math.abs(za) - Math.abs(zb);
    const cr = crossStrength(getCross(b)) - crossStrength(getCross(a));
    if (cr) return cr;
    const pa = hotPartners.has(a) ? 1 : 0;
    const pb = hotPartners.has(b) ? 1 : 0;
    if (pb !== pa) return pb - pa;
    return a - b;
  };
}

function hottestN(nums: NumberStat[]): number | null {
  if (!nums.length) return null;
  return [...nums].sort(byZDesc)[0].n;
}

export interface GannZInput {
  whiteMax: number;
  whiteCount: number;
  /** z[ball][n] for each white-ball position (draw order). */
  whiteZ: number[][];
  poolZ: number[];
  bonusMax?: number;
  bonusZ?: number[];
  tolerance: number;
}

/**
 * Deterministic Gann ticket from already-computed z-scores.
 * Candidates = Number-layout Square of 9 crosses (centre + cardinal + ordinal) in 1..pool.
 * Per-ball in draw order; if a ball has no unused candidate, fall back to remaining pooled candidates.
 */
export function selectGannFromZ(kind: GannKind, input: GannZInput): {
  whites: TopPickNumber[];
  bonus?: TopPickNumber;
  fallbackBalls: number[];
} {
  const { whiteMax, whiteCount, whiteZ, poolZ, bonusMax, bonusZ, tolerance } = input;
  const cands = crossCandidates(whiteMax);
  const candSet = new Set(cands.map((c) => c.n));
  const crossAt = (n: number) => crossOfNumber(n, whiteMax);
  const stateOf = (z: number): TuneState => (z < -tolerance ? 'flat' : z > tolerance ? 'sharp' : 'tuned');
  const toNum = (n: number, z: number, fallback = false): TopPickNumber => ({
    n,
    state: stateOf(z),
    z: +z.toFixed(3),
    cross: markCross(crossAt(n)),
    fallback: fallback || undefined,
  });

  let hot = 1;
  for (let n = 1; n <= whiteMax; n++) if ((poolZ[n] ?? -Infinity) > (poolZ[hot] ?? -Infinity)) hot = n;
  const hotPartners = new Set(partners(hot, whiteMax, (q) => q >= 1 && q <= whiteMax).map((p) => p.p));

  const used = new Set<number>();
  const whitesRaw: TopPickNumber[] = [];
  const fallbackBalls: number[] = [];
  for (let i = 0; i < whiteCount; i++) {
    const zBall = whiteZ[i];
    const onBall = cands.map((c) => c.n).filter((n) => !used.has(n) && Number.isFinite(zBall[n]));
    let n: number | undefined;
    let fallback = false;
    if (onBall.length) {
      onBall.sort(gannOrder(kind, hotPartners, (q) => zBall[q] ?? 0, crossAt));
      n = onBall[0];
    } else {
      const rest = cands.map((c) => c.n).filter((q) => !used.has(q) && Number.isFinite(poolZ[q]));
      if (rest.length) {
        rest.sort(gannOrder(kind, hotPartners, (q) => poolZ[q] ?? 0, crossAt));
        n = rest[0];
        fallback = true;
        fallbackBalls.push(i + 1);
      }
    }
    if (n === undefined) continue;
    used.add(n);
    whitesRaw.push(toNum(n, (fallback ? poolZ[n] : whiteZ[i][n]) ?? 0, fallback));
  }

  let bonus: TopPickNumber | undefined;
  if (bonusMax && bonusZ) {
    const bc = crossCandidates(bonusMax);
    const bCross = (n: number) => crossOfNumber(n, bonusMax);
    let bHot = 1;
    for (let n = 1; n <= bonusMax; n++) if ((bonusZ[n] ?? -Infinity) > (bonusZ[bHot] ?? -Infinity)) bHot = n;
    const bPartners = new Set(partners(bHot, bonusMax, (q) => q >= 1 && q <= bonusMax).map((p) => p.p));
    const opts = bc.map((c) => c.n).filter((n) => Number.isFinite(bonusZ[n]));
    opts.sort(gannOrder(kind, bPartners, (n) => bonusZ[n] ?? 0, bCross));
    if (opts[0] !== undefined) {
      const n = opts[0];
      bonus = {
        n,
        state: stateOf(bonusZ[n] ?? 0),
        z: +(bonusZ[n] ?? 0).toFixed(3),
        cross: markCross(bCross(n)),
      };
    }
  }
  return { whites: sortWhites(whitesRaw), bonus, fallbackBalls };
}

function statsToZ(st: PositionStats): number[] {
  const z = new Array(st.pos.max + 1).fill(NaN);
  for (const x of st.numbers) z[x.n] = x.z;
  return z;
}

function buildGannPicks(
  whiteStats: PositionStats[],
  pooled: PositionStats,
  bonusSt: PositionStats | undefined,
  era: Era,
  tolerance: number,
  bonusName: string,
): { picks: TopPick[]; candidates: GameTopPicks['gannCandidates'] } {
  const input: GannZInput = {
    whiteMax: era.whiteMax,
    whiteCount: era.whiteCount,
    whiteZ: whiteStats.map(statsToZ),
    poolZ: statsToZ(pooled),
    bonusMax: era.bonus?.max,
    bonusZ: bonusSt ? statsToZ(bonusSt) : undefined,
    tolerance,
  };
  const whiteC = crossCandidates(era.whiteMax);
  const bonusC = era.bonus ? crossCandidates(era.bonus.max) : [];
  const hotPool = hottestN(pooled.numbers);
  const kindMeta: { kind: GannKind; id: TopPickId; label: string; verb: string }[] = [
    { kind: 'sharp', id: 'gann-sharp', label: '#4 Gann Sharp', verb: 'sharpest unused' },
    { kind: 'tuned', id: 'gann-tuned', label: '#5 Gann Tuned', verb: 'most in-tune unused (smallest |z|)' },
    { kind: 'flat', id: 'gann-flat', label: '#6 Gann Flat', verb: 'flattest unused (most negative z)' },
  ];
  const picks = kindMeta.map(({ kind, id, label, verb }) => {
    const r = selectGannFromZ(kind, input);
    const fb = r.fallbackBalls.length
      ? ` Ball${r.fallbackBalls.length > 1 ? 's' : ''} ${r.fallbackBalls.join(', ')} had no unused cross number left, so a remaining pooled cross candidate was used.`
      : '';
    const b = r.bonus
      ? `; ${bonusName} ${r.bonus.n} is the ${kind === 'sharp' ? 'sharpest' : kind === 'flat' ? 'flattest' : 'most in-tune'} on its own crosses (${fmtZ(r.bonus.z)}, ${r.bonus.cross === 'ordinal' ? '✕ ordinal' : '✚ cardinal'})`
      : '';
    const lead = verb[0].toUpperCase() + verb.slice(1);
    return {
      id,
      label,
      group: 'gann' as const,
      whites: r.whites,
      bonus: r.bonus,
      rationale: `${lead} Number-layout cross number on each ball (✚ cardinal preferred over ✕ ordinal; then a harmonic partner of ${hotPool}, the hottest pooled number; then the lower number), then sorted${b}.${fb}`,
    };
  });
  return {
    picks,
    candidates: {
      whites: whiteC.length,
      bonus: era.bonus ? bonusC.length : null,
      whiteMax: era.whiteMax,
      bonusMax: era.bonus?.max ?? null,
    },
  };
}

export function formatTopPickLine(p: TopPick): string {
  const w = p.whites.map((x) => String(x.n).padStart(2, '0')).join(' ');
  return p.bonus !== undefined ? `${w}  +${String(p.bonus.n).padStart(2, '0')}` : w;
}

export function formatGameTopPicksText(g: GameTopPicks): string[] {
  const head = `current era, ±${g.tolerance}σ, ${g.order} order, whole era, as of ${g.asOf}`;
  const lines = [`   Frequency picks (${head}):`];
  for (const p of g.picks) lines.push(`     ${p.label.padEnd(18)} ${formatTopPickLine(p)}`);
  if (g.gannPicks?.length) {
    const c = g.gannCandidates;
    const bonus = c.bonus ? `, ${c.bonus} on the ${c.bonusMax ? (c.bonusMax <= 25 ? '5×5' : 'grid') : ''} Mega/Bonus crosses` : '';
    lines.push(`   Gann Square of 9 picks (Number-layout crosses: ${c.whites} of 1–${c.whiteMax}${bonus}; ${head}):`);
    for (const p of g.gannPicks) lines.push(`     ${p.label.padEnd(18)} ${formatTopPickLine(p)}`);
  }
  return lines;
}

/** Slim JSON for the summary / clipboard (no internal stats objects). */
export function serializeGameTopPicks(g: GameTopPicks) {
  return {
    game: g.game,
    name: g.name,
    era: g.eraLabel,
    settings: { tolerance: g.tolerance, order: g.order, window: 'whole era (current matrix)' },
    asOf: g.asOf,
    draws: g.draws,
    picks: g.picks.map(serializePick),
    gann: (g.gannPicks ?? []).map(serializePick),
    gannCandidates: g.gannCandidates,
  };
}

function serializePick(p: TopPick) {
  return {
    id: p.id,
    label: p.label,
    group: p.group,
    whites: p.whites.map((x) => x.n),
    whiteStates: p.whites.map((x) => x.state),
    whiteCrosses: p.whites.map((x) => x.cross),
    bonus: p.bonus?.n,
    bonusState: p.bonus?.state,
    bonusCross: p.bonus?.cross,
    line: formatTopPickLine(p),
    rationale: p.rationale,
  };
}
