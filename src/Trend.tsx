import { useMemo, useState } from 'react';
import type { Draw } from './games';
import type { PositionStats, TuneState } from './stats';
import { STATE_COLOR } from './Gauge';
import { fmtDate, sign } from './util';

interface Props {
  stats: PositionStats;
  draws: Draw[];
  tolerance: number;
  selN: number | null;
  onSelect: (n: number) => void;
}

const PALETTE = ['#ffffff', '#ffd166', '#b388ff', '#4dd0e1'];

export function Trend({ stats, draws, tolerance, selN, onSelect }: Props) {
  const pos = stats.pos;
  const maxW = Math.max(10, draws.length - 1);
  const [win, setWin] = useState(100);
  const W = Math.min(win, maxW);
  const [overlay, setOverlay] = useState<number[]>([]);
  const nums = [selN, ...overlay.filter((n) => n !== selN)].filter((n): n is number => n !== null).slice(0, 4);

  const series = useMemo(() => {
    const T = draws.length;
    return nums.map((n) => {
      const p = pos.prob(n);
      const pre = new Array(T + 1).fill(0);
      draws.forEach((d, i) => (pre[i + 1] = pre[i] + (pos.pick(d).includes(n) ? 1 : 0)));
      const sd = Math.sqrt(W * p * (1 - p));
      const pts: { i: number; z: number; state: TuneState }[] = [];
      for (let t = W - 1; t < T; t++) {
        const c = pre[t + 1] - pre[t + 1 - W];
        const z = sd > 0 ? (c - W * p) / sd : 0;
        pts.push({ i: t, z, state: z < -tolerance ? 'flat' : z > tolerance ? 'sharp' : 'tuned' });
      }
      const changes = pts.filter((x, k) => k > 0 && x.state !== pts[k - 1].state);
      return { n, pts, changes };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draws, pos, W, tolerance, nums.join(',')]);

  const CW = 1000, CH = 280, padL = 40, padB = 26;
  const T = draws.length;
  const lim = 4;
  const x = (i: number) => padL + ((i - (W - 1)) / Math.max(1, T - W)) * (CW - padL - 10);
  const y = (z: number) => 10 + ((lim - Math.max(-lim, Math.min(lim, z))) / (2 * lim)) * (CH - padB - 10);
  const years: { i: number; label: string }[] = [];
  for (let i = W - 1; i < T; i++) {
    const yr = draws[i].date.slice(0, 4);
    const prev = i > W - 1 ? draws[i - 1].date.slice(0, 4) : null;
    const mo = draws[i].date.slice(0, 7);
    const prevMo = i > W - 1 ? draws[i - 1].date.slice(0, 7) : null;
    if (T - W > 600 ? yr !== prev && prev !== null : mo !== prevMo && prevMo !== null && Number(mo.slice(5)) % 3 === 1)
      years.push({ i, label: T - W > 600 ? yr : mo });
  }
  const main = series[0];
  const quick = (kind: 'sharp' | 'flat') =>
    setOverlay(stats.numbers.filter((x) => x.state === kind && x.n !== selN).sort((a, b) => (kind === 'sharp' ? b.z - a.z : a.z - b.z)).slice(0, 3).map((x) => x.n));

  return (
    <div>
      <div className="pb-controls">
        <div className="pb-group">
          <span className="lbl">Rolling window · {W} draws</span>
          <input type="range" min={10} max={maxW} value={W} onChange={(e) => setWin(Number(e.target.value))} />
        </div>
        <div className="pb-group">
          <span className="lbl">Overlay</span>
          <div className="row">
            <button className="btn" onClick={() => quick('sharp')}>+ top 3 sharp</button>
            <button className="btn" onClick={() => quick('flat')}>+ top 3 flat</button>
            <input type="text" placeholder="e.g. 7, 21, 44" style={{ width: 130 }} onKeyDown={(e) => {
              if (e.key === 'Enter') setOverlay((e.target as HTMLInputElement).value.split(/[\s,]+/).map(Number).filter((n) => n >= 1 && n <= pos.max).slice(0, 3));
            }} />
            <button className="btn" onClick={() => setOverlay([])}>Clear</button>
          </div>
        </div>
      </div>
      {T <= W ? (
        <p className="muted">Need more draws than the rolling window.</p>
      ) : (
        <svg viewBox={`0 0 ${CW} ${CH}`} className="chart">
          <rect x={padL} y={y(lim)} width={CW - padL - 10} height={y(tolerance) - y(lim)} fill="rgba(255,107,61,0.06)" />
          <rect x={padL} y={y(-tolerance)} width={CW - padL - 10} height={y(-lim) - y(-tolerance)} fill="rgba(63,169,255,0.06)" />
          <rect x={padL} y={y(tolerance)} width={CW - padL - 10} height={y(-tolerance) - y(tolerance)} fill="rgba(57,255,136,0.10)" stroke="rgba(57,255,136,0.35)" strokeDasharray="3 3" />
          {[-3, -2, -1, 0, 1, 2, 3].map((z) => (
            <g key={z}>
              <line x1={padL} x2={CW - 10} y1={y(z)} y2={y(z)} className="grid" />
              <text x={padL - 6} y={y(z) + 4} className="axis" textAnchor="end">{z > 0 ? `+${z}σ` : `${z}σ`}</text>
            </g>
          ))}
          <text x={CW - 14} y={y(3.4)} className="axis" textAnchor="end" fill="#ff6b3d">♯ sharp</text>
          <text x={CW - 14} y={y(-3.4) + 8} className="axis" textAnchor="end">♭ flat</text>
          {years.map((t) => (
            <g key={t.i}>
              <line x1={x(t.i)} x2={x(t.i)} y1={10} y2={CH - padB} className="grid" />
              <text x={x(t.i)} y={CH - 8} className="axis" textAnchor="middle">{t.label}</text>
            </g>
          ))}
          {series.slice(1).map((s, k) => (
            <path key={s.n} d={s.pts.map((p, j) => `${j ? 'L' : 'M'} ${x(p.i).toFixed(1)} ${y(p.z).toFixed(1)}`).join(' ')} fill="none" stroke={PALETTE[k + 1]} strokeWidth="1.4" opacity="0.8" />
          ))}
          {main && (
            <>
              <path d={main.pts.map((p, j) => `${j ? 'L' : 'M'} ${x(p.i).toFixed(1)} ${y(p.z).toFixed(1)}`).join(' ')} fill="none" stroke={PALETTE[0]} strokeWidth="2.2" />
              {main.changes.map((c) => (
                <circle key={c.i} cx={x(c.i)} cy={y(c.z)} r="4" fill={STATE_COLOR[c.state]} stroke="#000" strokeWidth="1">
                  <title>{`${fmtDate(draws[c.i].date)}: became ${c.state} (${sign(c.z)}σ)`}</title>
                </circle>
              ))}
            </>
          )}
        </svg>
      )}
      <div className="gann-key" style={{ justifyContent: 'flex-start' }}>
        {series.map((s, k) => (
          <button key={s.n} className="pchip" style={{ color: PALETTE[k], borderColor: PALETTE[k] }} onClick={() => onSelect(s.n)}>
            {s.n} {s.pts.length ? `${sign(s.pts.at(-1)!.z)}σ` : ''}
          </button>
        ))}
        <span>dots = state changes of {selN} (hover for date)</span>
      </div>
      {main && main.changes.length > 0 && (
        <div className="changes">
          <b>Recent state changes for {main.n}:</b>{' '}
          {main.changes.slice(-8).reverse().map((c) => (
            <span key={c.i} style={{ color: STATE_COLOR[c.state] }}>
              {fmtDate(draws[c.i].date)} → {c.state}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
