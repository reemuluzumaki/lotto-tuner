// Gann Square of 9 geometry.
//
// Orientation used everywhere in the app (one canonical choice, kept consistent):
//   * 1 sits in the centre, 2 is directly to the RIGHT (east) of it, and the spiral winds CLOCKWISE
//     as drawn on screen (right, down, left, up, ...).  Ring 1 is therefore
//         7 8 9
//         6 1 2
//         5 4 3
//   * The odd squares 9, 25, 49, 81 all land on the upper-right diagonal (the 45° ordinal line);
//     the even squares 4, 16, 36, 64 sit just off the opposite (lower-left) diagonal.
//   * Angles are measured on the screen like a compass-bearing rose:  0° = east (right), increasing
//     clockwise (90° = down/south, 180° = left, 270° = up).  The upper-right diagonal is therefore 315°.
export type Cross = 'center' | 'cardinal' | 'ordinal' | 'off';

export interface Pt {
  x: number; // +right
  y: number; // +down
}

/** Smallest odd square grid (3, 5, 7, 9, ...) that holds positions 1..maxP. */
export function gridSize(maxP: number): number {
  let k = 3;
  while (k * k < maxP) k += 2;
  return k;
}

/** Cell offsets from the centre for positions 1..k² (index p-1). */
export function spiral(k: number): Pt[] {
  const total = k * k;
  const pts: Pt[] = [{ x: 0, y: 0 }];
  const dirs = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  let x = 0, y = 0, d = 0, len = 1;
  while (pts.length < total) {
    for (let rep = 0; rep < 2 && pts.length < total; rep++) {
      for (let s = 0; s < len && pts.length < total; s++) {
        x += dirs[d][0];
        y += dirs[d][1];
        pts.push({ x, y });
      }
      d = (d + 1) % 4;
    }
    len++;
  }
  return pts;
}

/** Cardinal cross = the centre row and column (0/90/180/270°); ordinal cross = the two diagonals (45/135/225/315°). */
export function crossOf(p: Pt): Cross {
  if (p.x === 0 && p.y === 0) return 'center';
  if (p.x === 0 || p.y === 0) return 'cardinal';
  if (Math.abs(p.x) === Math.abs(p.y)) return 'ordinal';
  return 'off';
}

/** Gann angle on the continuous spiral: (180·√n − 225) mod 360.  One full turn = +2 in √n = 360°. */
export function gannAngle(n: number): number {
  return (((Math.sqrt(n) * 180 - 225) % 360) + 360) % 360;
}

/** Nearest of the eight 45° rays, as a label. */
export function nearestRay(angle: number): { deg: number; kind: 'cardinal' | 'ordinal' } {
  const deg = (Math.round(angle / 45) * 45) % 360;
  return { deg, kind: deg % 90 === 0 ? 'cardinal' : 'ordinal' };
}

export interface Partner {
  p: number;
  shift: 0 | 90 | 180 | 270;
  dRoot: number; // offset applied to √n
}

/**
 * Harmonic partners of position `p` inside 1..maxP.
 *   same angle (0°):    (√p ± 2k)²       – the same ray, other rings
 *   +90° / 270° turns:  (√p ± 0.5)² ...  – every half-unit of √ is a quarter turn
 *   180°:               (√p ± 1)² ...
 * Values are rounded to the nearest whole position (the continuous formula rarely lands exactly on an integer).
 */
export function partners(p: number, maxP: number, exists: (n: number) => boolean): Partner[] {
  const r = Math.sqrt(p);
  const seen = new Set<number>([p]);
  const out: Partner[] = [];
  const maxJ = Math.ceil(2 * Math.sqrt(maxP)) + 2;
  const js: number[] = [];
  for (let j = 1; j <= maxJ; j++) js.push(j, -j);
  for (const j of js) {
    const d = j * 0.5;
    if (r + d < 1) continue;
    const q = Math.round((r + d) ** 2);
    if (q < 1 || q > maxP || seen.has(q) || !exists(q)) continue;
    seen.add(q);
    const shift = ((((d * 180) % 360) + 360) % 360) as 0 | 90 | 180 | 270;
    out.push({ p: q, shift, dRoot: d });
  }
  return out;
}

/** Square-of-9 cell of lottery number `n` in the Number layout of a 1..maxP pool. */
export function crossOfNumber(n: number, maxP: number): Cross {
  if (n < 1) return 'off';
  const pts = spiral(gridSize(maxP));
  return n <= pts.length ? crossOf(pts[n - 1]) : 'off';
}

/** Numbers 1..maxP that sit on the centre, the cardinal cross or the ordinal cross (Number layout). */
export function crossCandidates(maxP: number): { n: number; cross: Exclude<Cross, 'off'> }[] {
  const pts = spiral(gridSize(maxP));
  const out: { n: number; cross: Exclude<Cross, 'off'> }[] = [];
  for (let n = 1; n <= maxP && n <= pts.length; n++) {
    const c = crossOf(pts[n - 1]);
    if (c !== 'off') out.push({ n, cross: c });
  }
  return out;
}

/** Centre ranks ahead of cardinal, cardinal ahead of ordinal (cardinal is treated as the stronger Gann line). */
export function crossStrength(c: Cross): number {
  return c === 'center' ? 2 : c === 'cardinal' ? 1 : c === 'ordinal' ? 0 : -1;
}
