import { useMemo } from 'react';
import type { NumberStat, PositionStats } from './stats';
import { STATE_COLOR } from './Gauge';
import { crossOf, gannAngle, gridSize, nearestRay, partners, spiral, type Cross } from './gann';

export type GannLayout = 'rank' | 'number';

const CELL = 60;
const CARD = '#ffd166';
const ORD = '#b388ff';

interface Props {
  stats: PositionStats;
  ordered: NumberStat[]; // frequency-sorted list in the order used for the rank layout
  orderLabel: string;
  layout: GannLayout;
  setLayout: (l: GannLayout) => void;
  selN: number | null;
  onSelect: (n: number) => void;
}

const SHIFT_LABEL: Record<number, string> = {
  0: 'same angle, other rings · √n ± 2, ±4…',
  90: 'quarter turn clockwise · √n + 0.5, − 1.5, + 2.5…',
  180: 'half turn · √n ± 1, ± 3…',
  270: 'quarter turn anticlockwise · √n − 0.5, + 1.5, − 2.5…',
};

export function GannPanel({ stats, ordered, orderLabel, layout, setLayout, selN, onSelect }: Props) {
  const byN = useMemo(() => new Map(stats.numbers.map((x) => [x.n, x])), [stats]);
  const maxP = layout === 'number' ? stats.pos.max : ordered.length;
  const k = gridSize(maxP);
  const h = (k - 1) / 2;
  const pts = useMemo(() => spiral(k), [k]);
  const size = k * CELL;

  const at = (p: number): NumberStat | undefined => (layout === 'number' ? byN.get(p) : ordered[p - 1]);
  const posOf = (n: number | null): number | null => {
    if (n === null) return null;
    if (layout === 'number') return n;
    const i = ordered.findIndex((x) => x.n === n);
    return i < 0 ? null : i + 1;
  };
  const selP = posOf(selN);
  const sel = selN !== null ? byN.get(selN) : undefined;

  const cells = pts.map((pt, i) => ({ p: i + 1, pt, stat: at(i + 1), cross: crossOf(pt) }));

  const tally = useMemo(() => {
    const t: Record<Cross, { flat: number; tuned: number; sharp: number; total: number; slots: number }> = {
      center: { flat: 0, tuned: 0, sharp: 0, total: 0, slots: 0 },
      cardinal: { flat: 0, tuned: 0, sharp: 0, total: 0, slots: 0 },
      ordinal: { flat: 0, tuned: 0, sharp: 0, total: 0, slots: 0 },
      off: { flat: 0, tuned: 0, sharp: 0, total: 0, slots: 0 },
    };
    cells.forEach((c) => {
      if (c.p > maxP) return;
      const row = t[c.cross];
      row.slots++;
      if (c.stat) {
        row[c.stat.state]++;
        row.total++;
      }
    });
    return t;
  }, [cells, maxP]);

  const pr = useMemo(
    () => (selP === null ? [] : partners(selP, maxP, (q) => !!at(q))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selP, maxP, layout, stats, ordered],
  );
  const partnerSet = new Map(pr.map((x) => [x.p, x]));
  const angle = selP !== null ? gannAngle(selP) : null;
  const ray = angle !== null ? nearestRay(angle) : null;
  const selCell = selP !== null ? cells[selP - 1] : undefined;

  const px = (v: number) => (v + h) * CELL;
  const rowDefs: { key: Cross; label: string; glyph: string; color: string }[] = [
    { key: 'cardinal', label: 'Cardinal cross', glyph: '✚', color: CARD },
    { key: 'ordinal', label: 'Ordinal cross', glyph: '✕', color: ORD },
    { key: 'off', label: 'Off-cross', glyph: '·', color: '#8592a6' },
    { key: 'center', label: 'Centre', glyph: '◉', color: '#e7ecf3' },
  ];
  const diagLen = size * Math.SQRT2;

  return (
    <section className="gann-panel">
      <div className="gann-head">
        <h2>
          Gann Square of 9 <span className="muted">· {stats.pos.label}</span>
        </h2>
        <div className="seg small" role="tablist" aria-label="Gann layout">
          <button className={layout === 'rank' ? 'on' : ''} onClick={() => setLayout('rank')} title="Frequency-sorted list wound along the spiral: rank 1 in the centre">
            Rank layout
          </button>
          <button className={layout === 'number' ? 'on' : ''} onClick={() => setLayout('number')} title="Each lottery number sits at its own Gann position">
            Number layout
          </button>
        </div>
      </div>
      <p className="gann-explain">
        {layout === 'rank' ? (
          <>
            <b>Rank layout:</b> the sorted list above ({orderLabel}) is wound along the spiral — rank 1 in the centre, the last rank on the outer edge. Each cell shows the number, its hits and its tuner colour;
            the small figure in the corner is its rank (= its Square-of-9 position).
          </>
        ) : (
          <>
            <b>Number layout:</b> each lottery number sits at its own Gann position (1 in the centre), coloured ♭ / ● / ♯ with its hit count.
          </>
        )}
      </p>
      <div className="gann-body">
        <div className="gann-grid-wrap">
          <svg viewBox={`0 0 ${size} ${size}`} className="gann-svg" style={{ maxWidth: k * 66 }} role="img" aria-label="Gann Square of 9">
            <defs>
              <clipPath id="gann-clip">
                <rect x="0" y="0" width={size} height={size} rx="14" />
              </clipPath>
            </defs>
            <rect x="0" y="0" width={size} height={size} rx="14" fill="#0b0e13" stroke="#232b37" />
            <g clipPath="url(#gann-clip)">
              {/* cardinal cross (centre row + column) */}
              <rect x="0" y={px(0)} width={size} height={CELL} fill={CARD} opacity="0.10" />
              <rect x={px(0)} y="0" width={CELL} height={size} fill={CARD} opacity="0.10" />
              {/* ordinal cross (two diagonals) */}
              {[45, -45].map((a) => (
                <rect key={a} x={size / 2 - diagLen / 2} y={size / 2 - CELL / 2} width={diagLen} height={CELL} fill={ORD} opacity="0.11" transform={`rotate(${a} ${size / 2} ${size / 2})`} />
              ))}
            </g>
            {cells.map((c) => {
              const x0 = px(c.pt.x), y0 = px(c.pt.y);
              const st = c.stat;
              const used = c.p <= maxP && !!st;
              const color = st ? STATE_COLOR[st.state] : '#3a4452';
              const isSel = selP === c.p;
              const part = partnerSet.get(c.p);
              return (
                <g key={c.p} className={`gcell ${used ? 'used' : 'empty'}`} onClick={() => used && st && onSelect(st.n)}>
                  <title>
                    {st
                      ? `${st.n} · ${st.state} · ${st.count} hits · ${st.z >= 0 ? '+' : '−'}${Math.abs(st.z).toFixed(2)}σ · position ${c.p} · Gann angle ${gannAngle(c.p).toFixed(1)}° · ${c.cross}`
                      : `position ${c.p} (unused)`}
                  </title>
                  <rect
                    x={x0 + 2.5}
                    y={y0 + 2.5}
                    width={CELL - 5}
                    height={CELL - 5}
                    rx="8"
                    fill={used ? color : '#151a22'}
                    fillOpacity={used ? 0.2 : 0.5}
                    stroke={isSel ? '#fff' : part ? '#fff' : used ? color : '#232b37'}
                    strokeOpacity={isSel ? 1 : part ? 0.85 : used ? 0.65 : 1}
                    strokeWidth={isSel ? 3.5 : part ? 2 : 1.3}
                    strokeDasharray={part && !isSel ? '4 3' : undefined}
                  />
                  {used && st ? (
                    <>
                      <text x={x0 + CELL / 2} y={y0 + CELL / 2 + 4} className="gnum" fill={color}>
                        {st.n}
                      </text>
                      <text x={x0 + CELL / 2} y={y0 + CELL - 11} className="gcnt">
                        {st.count}
                      </text>
                      {layout === 'rank' && (
                        <text x={x0 + 7} y={y0 + 14} className="grank">
                          {c.p}
                        </text>
                      )}
                    </>
                  ) : (
                    <text x={x0 + CELL / 2} y={y0 + CELL / 2 + 4} className="gnum-empty">
                      {layout === 'number' ? c.p : ''}
                    </text>
                  )}
                  {used && c.cross === 'cardinal' && (
                    <text x={x0 + CELL - 9} y={y0 + 15} className="gmark" fill={CARD}>
                      +
                    </text>
                  )}
                  {used && c.cross === 'ordinal' && (
                    <text x={x0 + CELL - 9} y={y0 + 15} className="gmark" fill={ORD}>
                      ×
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          <div className="gann-key">
            <span style={{ color: CARD }}>✚ cardinal cross 0/90/180/270°</span>
            <span style={{ color: ORD }}>✕ ordinal cross 45/135/225/315°</span>
            <span>dashed outline = harmonic partner of the selection</span>
          </div>
        </div>

        <div className="gann-side">
          <div className="gann-card">
            <h3>Selected</h3>
            {sel && selP !== null && angle !== null && ray && selCell ? (
              <div className="gann-sel">
                <div>
                  <span>Number</span>
                  <b style={{ color: STATE_COLOR[sel.state] }}>{sel.n}</b>
                </div>
                <div>
                  <span>{layout === 'rank' ? `Rank position` : 'Position'}</span>
                  <b>{selP}</b>
                </div>
                <div>
                  <span>Gann angle</span>
                  <b>{angle.toFixed(1)}°</b>
                </div>
                <div>
                  <span>Cell on grid</span>
                  <b style={{ color: selCell.cross === 'cardinal' ? CARD : selCell.cross === 'ordinal' ? ORD : undefined }}>
                    {selCell.cross === 'center' ? 'centre' : selCell.cross === 'off' ? 'off-cross' : `${selCell.cross} cross`}
                  </b>
                </div>
                <div className="wide">
                  <span>Nearest ray</span>
                  <b>
                    {ray.deg}° ({ray.kind}) · ring √{selP} = {Math.sqrt(selP).toFixed(3)}
                  </b>
                </div>
              </div>
            ) : (
              <p className="muted">Select a number.</p>
            )}
          </div>

          <div className="gann-card">
            <h3>Where the states fall</h3>
            <table className="gann-table">
              <thead>
                <tr>
                  <th></th>
                  <th style={{ color: STATE_COLOR.flat }}>♭ Flat</th>
                  <th style={{ color: STATE_COLOR.tuned }}>● Tuned</th>
                  <th style={{ color: STATE_COLOR.sharp }}>♯ Sharp</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {rowDefs.map((r) => (
                  <tr key={r.key}>
                    <td style={{ color: r.color }}>
                      {r.glyph} {r.label}
                    </td>
                    <td>{tally[r.key].flat}</td>
                    <td>{tally[r.key].tuned}</td>
                    <td>{tally[r.key].sharp}</td>
                    <td>
                      <b>{tally[r.key].total}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted small">
              {layout === 'rank' ? 'Cross membership follows the rank position, so ♯ numbers (hot) mostly fill the inner rings by construction.' : 'Cross membership follows each number’s own position.'}
            </p>
          </div>

          <div className="gann-card">
            <h3>Harmonic partners of {selN ?? '–'}</h3>
            {pr.length === 0 && <p className="muted">No partners inside the pool.</p>}
            {[0, 90, 180, 270].map((s) => {
              const list = pr.filter((x) => x.shift === s);
              if (!list.length) return null;
              return (
                <div key={s} className="partner-row">
                  <div className="partner-label">
                    <b>{s}°</b> {SHIFT_LABEL[s]}
                  </div>
                  <div className="partner-chips">
                    {list.map((x) => {
                      const st = at(x.p)!;
                      return (
                        <button key={x.p} className={`pchip st-${st.state} ${st.n === selN ? 'sel' : ''}`} onClick={() => onSelect(st.n)} title={`${layout === 'rank' ? `rank ${x.p} → number ${st.n}` : `number ${st.n}`} · ${st.state} · ${st.count} hits · (√${selP} ${x.dRoot >= 0 ? '+' : '−'} ${Math.abs(x.dRoot)})²`}>
                          {st.n}
                          {layout === 'rank' && <i>#{x.p}</i>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {pr.length > 0 && (
              <p className="muted small">
                Of {pr.length} partners:{' '}
                <span style={{ color: STATE_COLOR.flat }}>♭{pr.filter((x) => at(x.p)!.state === 'flat').length}</span>{' '}
                <span style={{ color: STATE_COLOR.tuned }}>●{pr.filter((x) => at(x.p)!.state === 'tuned').length}</span>{' '}
                <span style={{ color: STATE_COLOR.sharp }}>♯{pr.filter((x) => at(x.p)!.state === 'sharp').length}</span>
              </p>
            )}
          </div>
        </div>
      </div>
      <div className="gann-note">
        <p>
          <b>How it is drawn.</b> Square of 9 layout: 1 in the centre, 2 to its right, winding <b>clockwise</b> (right, down, left, up…), so 3 is lower-right, 5 lower-left, 7 upper-left and the odd squares 9, 25, 49, 81 line up on the
          upper-right diagonal. Grid = smallest odd square holding the pool ({k}×{k} = {k * k}). <b>Cardinal cross</b> = centre row + column; <b>ordinal cross</b> = the two diagonals.
          <b> Gann angle</b> = (180·√n − 225) mod 360, measured from east (right) clockwise on screen; each +2 in √n is one full turn, so +0.5 = 90°, +1 = 180°. The √ formula is continuous, so for the first rings it can sit
          up to ~45° away from the actual cell and converges outward. <b>Partners</b>: (√n ± 2k)² share the angle on other rings; (√n ± 0.5)², (√n ± 1)², (√n ± 1.5)² are the 90°/180°/270° turns; results are rounded to whole numbers and kept inside the pool.
        </p>
        <p className="disclaimer">
          ⚠ The Square of 9 is a geometric / esoteric overlay. It has <b>no predictive power</b> over random lottery draws — every draw is independent, and where a number lands on the spiral says nothing about its odds.
        </p>
      </div>
    </section>
  );
}
