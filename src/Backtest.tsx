import { useEffect, useMemo, useState } from 'react';
import type { Draw, Era } from './games';
import type { OrderMode } from './stats';
import { runBacktest, type BacktestResult, type BacktestStrategy } from './backtestEngine';
import type { PickConfig } from './picks';
import { fmtDate, fmtP, sign } from './util';

interface Props {
  era: Era;
  eraDraws: Draw[];
  windowDraws: Draw[];
  order: OrderMode;
  tolerance: number;
  cfg: PickConfig;
}

const FREQ: { id: BacktestStrategy; label: string }[] = [
  { id: 'sharp', label: '♯ Sharp' },
  { id: 'flat', label: '♭ Flat' },
  { id: 'tuned', label: '● Tuned' },
  { id: 'mix', label: 'Mix' },
  { id: 'random', label: '🎲 Random' },
];
const GANN: { id: BacktestStrategy; label: string }[] = [
  { id: 'gann-sharp', label: '✚ Gann Sharp' },
  { id: 'gann-tuned', label: '✚ Gann Tuned' },
  { id: 'gann-flat', label: '✚ Gann Flat' },
];
const STRATS = [...FREQ, ...GANN];
const LOOKBACKS = [50, 100, 250, 500, 0];

export function Backtest({ era, eraDraws, windowDraws, order, tolerance, cfg }: Props) {
  const [strategy, setStrategy] = useState<BacktestStrategy>('sharp');
  const [lookback, setLookback] = useState(100);
  const [tpd, setTpd] = useState(5);
  const [compare, setCompare] = useState<{ id: BacktestStrategy; r: BacktestResult }[] | null>(null);
  const from = windowDraws[0]?.date ?? '';
  const to = windowDraws.at(-1)?.date ?? '';
  const params = (strat: BacktestStrategy) => ({
    era, draws: eraDraws, testFrom: from, testTo: to, order, tolerance,
    lookback, minPrior: lookback || 100, ticketsPerDraw: tpd,
    strategy: strat,
    cfg: { ...cfg, preset: strat.startsWith('gann-') ? 'sharp' : (strat as PickConfig['preset']) },
  });
  const res = useMemo(() => runBacktest(params(strategy)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [era, eraDraws, from, to, order, tolerance, lookback, tpd, cfg, strategy]);

  // a comparison table is only valid for the settings it was run with
  useEffect(() => setCompare(null), [era, eraDraws, from, to, order, tolerance, lookback, tpd, cfg]);
  const runCompare = () => setCompare(STRATS.map((s) => ({ id: s.id, r: runBacktest(params(s.id)) })));

  const verdict = (r: BacktestResult) => {
    const s = r.strat;
    if (r.testDraws < 30) return { cls: 'neutral', text: 'Too few test draws for a meaningful result.' };
    if (s.p >= 0.05) return { cls: 'neutral', text: `No better than random. Average ${s.mean.toFixed(3)} white matches per ticket vs ${r.theoryMean.toFixed(3)} expected by pure chance (z ${sign(s.z)}, p ${fmtP(s.p)}).` };
    if (s.z > 0) return { cls: 'up', text: `Above chance at p ${fmtP(s.p)} (z ${sign(s.z)}). Treat with suspicion: trying several strategies makes a 1-in-20 fluke likely, and draws are independent.` };
    return { cls: 'down', text: `Below chance at p ${fmtP(s.p)} (z ${sign(s.z)}) – almost certainly a fluke of this sample.` };
  };
  const v = verdict(res);
  const label = STRATS.find((s) => s.id === strategy)!.label;

  return (
    <div className="bt">
      <div className="pb-controls">
        <div className="pb-group">
          <span className="lbl">Strategy</span>
          <div className="seg small">
            {FREQ.map((s) => (
              <button key={s.id} className={strategy === s.id ? 'on' : ''} onClick={() => setStrategy(s.id)}>{s.label}</button>
            ))}
          </div>
          <div className="seg small">
            {GANN.map((s) => (
              <button key={s.id} className={strategy === s.id ? 'on' : ''} onClick={() => setStrategy(s.id)}>{s.label}</button>
            ))}
          </div>
        </div>
        <div className="pb-group">
          <span className="lbl">Lookback (prior draws)</span>
          <div className="seg small">
            {LOOKBACKS.map((l) => (
              <button key={l} className={lookback === l ? 'on' : ''} onClick={() => setLookback(l)}>{l || 'All prior'}</button>
            ))}
          </div>
        </div>
        <div className="pb-group">
          <span className="lbl">Tickets per draw</span>
          <input type="number" min={1} max={50} value={tpd} onChange={(e) => setTpd(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} />
        </div>
        <div className="pb-group">
          <span className="lbl">&nbsp;</span>
          <button className="btn" onClick={runCompare}>Compare all strategies</button>
        </div>
      </div>
      <p className="muted tiny">
        Walk-forward: for every draw in the analysis window ({from && fmtDate(from)} → {to && fmtDate(to)}) the tuner states are recomputed from only the {lookback || 'all'} draws before it inside this era
        (tolerance ±{tolerance.toFixed(2)}σ, {order === 'draw' ? 'draw order' : 'sorted'}), {tpd} ticket(s) are generated with the Pick builder’s scope / mix / Gann filter / bonus rule, and scored by how many white balls match
        (any order). A same-size set of purely random tickets is scored alongside. Gann Sharp / Tuned / Flat issue one deterministic ticket per draw (Number-layout crosses, same method as the Top Picks panel). Draws need {lookback || 100} prior draws before they are tested. Ran in {res.ms.toFixed(0)} ms.
      </p>

      <div className={`verdict ${v.cls}`}>
        <b>{label}:</b> {v.text}
      </div>

      <div className="bt-grid">
        <div className="bt-card">
          <h3>Headline</h3>
          <table className="gann-table">
            <thead>
              <tr><th></th><th>{label}</th><th>Random</th><th>Theory</th></tr>
            </thead>
            <tbody>
              <tr><td>Test draws</td><td>{res.testDraws}</td><td>{res.testDraws}</td><td>–</td></tr>
              <tr><td>Tickets</td><td>{res.strat.tickets}</td><td>{res.random.tickets}</td><td>–</td></tr>
              <tr><td>Avg white matches</td><td><b>{res.strat.mean.toFixed(4)}</b></td><td>{res.random.mean.toFixed(4)}</td><td>{res.theoryMean.toFixed(4)}</td></tr>
              <tr><td>z vs theory</td><td>{sign(res.strat.z)}</td><td>{sign(res.random.z)}</td><td>0</td></tr>
              <tr><td>p (two-sided)</td><td>{fmtP(res.strat.p)}</td><td>{fmtP(res.random.p)}</td><td>–</td></tr>
              {res.bonusP !== null && (
                <tr>
                  <td>{era.bonus!.short} hit rate</td>
                  <td>{((res.strat.bonusHits / Math.max(1, res.strat.tickets)) * 100).toFixed(2)}%</td>
                  <td>{((res.random.bonusHits / Math.max(1, res.random.tickets)) * 100).toFixed(2)}%</td>
                  <td>{(res.bonusP * 100).toFixed(2)}%</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="bt-card">
          <h3>Match-count distribution (% of tickets)</h3>
          <DistChart res={res} label={label} />
        </div>
      </div>

      <div className="bt-card" style={{ marginTop: 12 }}>
        <h3>Cumulative excess white matches vs pure chance <span className="muted">(per-draw average − {res.theoryMean.toFixed(3)}, summed; shaded = ±2σ chance envelope)</span></h3>
        <CumChart res={res} label={label} />
      </div>

      {compare && (
        <div className="bt-card" style={{ marginTop: 12 }}>
          <h3>All strategies · same settings</h3>
          <table className="gann-table">
            <thead>
              <tr><th>Strategy</th><th>Draws</th><th>Avg matches</th><th>Theory</th><th>z</th><th>p</th><th>3+ matches</th><th>Verdict</th></tr>
            </thead>
            <tbody>
              {compare.map(({ id, r }) => (
                <tr key={id}>
                  <td>{STRATS.find((s) => s.id === id)!.label}</td>
                  <td>{r.testDraws}</td>
                  <td>{r.strat.mean.toFixed(4)}</td>
                  <td>{r.theoryMean.toFixed(4)}</td>
                  <td>{sign(r.strat.z)}</td>
                  <td>{fmtP(r.strat.p)}</td>
                  <td>{r.strat.dist.slice(3).reduce((a, b) => a + b, 0)} / {r.strat.tickets}</td>
                  <td>{r.strat.p >= 0.05 ? 'no better than random' : r.strat.z > 0 ? 'above chance (check multiple testing)' : 'below chance'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DistChart({ res, label }: { res: BacktestResult; label: string }) {
  const W = 520, H = 200, pad = 30;
  const rows = res.theory.map((t, k) => ({
    k,
    s: res.strat.tickets ? res.strat.dist[k] / res.strat.tickets : 0,
    r: res.random.tickets ? res.random.dist[k] / res.random.tickets : 0,
    t,
  }));
  const max = Math.max(...rows.map((x) => Math.max(x.s, x.r, x.t)), 0.01);
  const bw = (W - pad) / rows.length;
  const y = (v: number) => H - 22 - (v / max) * (H - 40);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart">
        {rows.map((x, i) => {
          const x0 = pad + i * bw;
          return (
            <g key={x.k}>
              <rect x={x0 + bw * 0.12} y={y(x.s)} width={bw * 0.24} height={H - 22 - y(x.s)} fill="#ffd166" rx="2" />
              <rect x={x0 + bw * 0.38} y={y(x.r)} width={bw * 0.24} height={H - 22 - y(x.r)} fill="#8592a6" rx="2" />
              <rect x={x0 + bw * 0.64} y={y(x.t)} width={bw * 0.24} height={H - 22 - y(x.t)} fill="none" stroke="#39ff88" strokeWidth="2" rx="2" />
              <text x={x0 + bw / 2} y={H - 6} className="axis" textAnchor="middle">{x.k} match{x.k === 1 ? '' : 'es'}</text>
              <text x={x0 + bw / 2} y={Math.min(y(x.s), y(x.r), y(x.t)) - 4} className="axis" textAnchor="middle">{(x.s * 100).toFixed(x.s < 0.01 ? 2 : 1)}%</text>
            </g>
          );
        })}
      </svg>
      <div className="gann-key" style={{ justifyContent: 'flex-start' }}>
        <span style={{ color: '#ffd166' }}>■ {label}</span>
        <span style={{ color: '#8592a6' }}>■ random tickets</span>
        <span style={{ color: '#39ff88' }}>□ exact hypergeometric</span>
      </div>
    </div>
  );
}

function CumChart({ res, label }: { res: BacktestResult; label: string }) {
  const W = 1000, H = 220, padL = 44;
  const n = res.strat.cum.length;
  if (n < 2) return <p className="muted">Not enough test draws.</p>;
  // chance envelope for the sum of per-draw means: each draw mean has variance ≈ theoryVar / ticketsPerDraw
  const tpd = res.strat.tickets / n;
  const sd1 = Math.sqrt(res.theoryVar / tpd);
  const env = (i: number) => 2 * sd1 * Math.sqrt(i + 1);
  const lim = Math.max(env(n - 1), ...res.strat.cum.map(Math.abs), ...res.random.cum.map(Math.abs)) * 1.1;
  const x = (i: number) => padL + (i / (n - 1)) * (W - padL - 8);
  const y = (v: number) => H / 2 - (v / lim) * (H / 2 - 12);
  const path = (a: number[]) => a.map((v, i) => `${i ? 'L' : 'M'} ${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const up = Array.from({ length: n }, (_, i) => `${i ? 'L' : 'M'} ${x(i)} ${y(env(i))}`).join(' ');
  const dn = Array.from({ length: n }, (_, i) => `L ${x(n - 1 - i)} ${y(-env(n - 1 - i))}`).join(' ');
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart">
        <path d={`${up} ${dn} Z`} fill="rgba(57,255,136,0.08)" stroke="rgba(57,255,136,0.3)" strokeDasharray="3 3" />
        <line x1={padL} x2={W} y1={y(0)} y2={y(0)} stroke="#39ff88" strokeWidth="1.5" />
        {[-1, -0.5, 0.5, 1].map((f) => (
          <text key={f} x={padL - 6} y={y(lim * f * 0.9) + 4} className="axis" textAnchor="end">{(lim * f * 0.9).toFixed(1)}</text>
        ))}
        <path d={path(res.random.cum)} fill="none" stroke="#8592a6" strokeWidth="1.5" />
        <path d={path(res.strat.cum)} fill="none" stroke="#ffd166" strokeWidth="2.2" />
        <text x={padL + 4} y={H - 6} className="axis">{res.firstDate}</text>
        <text x={W - 8} y={H - 6} className="axis" textAnchor="end">{res.lastDate}</text>
      </svg>
      <div className="gann-key" style={{ justifyContent: 'flex-start' }}>
        <span style={{ color: '#ffd166' }}>— {label}</span>
        <span style={{ color: '#8592a6' }}>— random tickets</span>
        <span style={{ color: '#39ff88' }}>— pure-chance expectation (0) with ±2σ band</span>
      </div>
    </div>
  );
}
