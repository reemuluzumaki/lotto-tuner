import type { Draw } from './games';
import type { Position } from './stats';

export interface GapStat {
  n: number;
  hits: number;
  current: number; // draws since last hit (misses); = draws in window if never hit
  neverHit: boolean;
  avgGap: number | null; // mean completed gap (misses between consecutive hits)
  maxGap: number; // includes the current open gap
  expectedGap: number; // geometric mean (1-p)/p
  sdGap: number; // sqrt(1-p)/p
  z: number; // (current - expected) / sd
  pAtLeast: number; // P(gap >= current) = (1-p)^current
}

export function gapStats(pos: Position, draws: Draw[]): Map<number, GapStat> {
  const hitsAt: number[][] = Array.from({ length: pos.max + 1 }, () => []);
  draws.forEach((d, i) => {
    for (const v of pos.pick(d)) if (v >= 1 && v <= pos.max) hitsAt[v].push(i);
  });
  const n = draws.length;
  const out = new Map<number, GapStat>();
  for (let j = 1; j <= pos.max; j++) {
    const p = pos.prob(j);
    if (p <= 0) continue;
    const h = hitsAt[j];
    const current = h.length ? n - 1 - h[h.length - 1] : n;
    const gaps: number[] = [];
    for (let i = 1; i < h.length; i++) gaps.push(h[i] - h[i - 1] - 1);
    const expectedGap = (1 - p) / p;
    const sdGap = Math.sqrt(1 - p) / p;
    out.set(j, {
      n: j,
      hits: h.length,
      current,
      neverHit: h.length === 0,
      avgGap: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null,
      maxGap: Math.max(current, h.length ? h[0] : 0, ...gaps),
      expectedGap,
      sdGap,
      z: sdGap > 0 ? (current - expectedGap) / sdGap : 0,
      pAtLeast: Math.pow(1 - p, current),
    });
  }
  return out;
}
