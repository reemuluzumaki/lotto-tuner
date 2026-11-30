import { useEffect, useMemo, useRef, useState } from 'react';
import type { Draw, Era } from './games';
import { sign } from './util';

interface Props {
  era: Era;
  draws: Draw[];
  focus: number | null;
  onFocus: (n: number) => void;
}

interface Cell { a: number; b: number; c: number; z: number }

export function Pairs({ era, draws, focus, onFocus }: Props) {
  const N = era.whiteMax, m = era.whiteCount;
  const n = draws.length;
  const p = (m * (m - 1)) / (N * (N - 1));
  const E = n * p;
  const sd = Math.sqrt(n * p * (1 - p));
  const counts = useMemo(() => {
    const c = Array.from({ length: N + 1 }, () => new Array(N + 1).fill(0));
    for (const d of draws) {
      const w = d.numbers.slice(0, m);
      for (let i = 0; i < w.length; i++) for (let j = i + 1; j < w.length; j++) { c[w[i]][w[j]]++; c[w[j]][w[i]]++; }
    }
    return c;
  }, [draws, N, m]);
  const z = (a: number, b: number) => (sd > 0 ? (counts[a][b] - E) / sd : 0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState<{ cell: Cell; x: number; y: number } | null>(null);
  const cs = Math.max(6, Math.floor(640 / N));
  const off = 24;
  const size = off + cs * N;

  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = size * dpr; cv.height = size * dpr;
    const g = cv.getContext('2d')!;
    g.scale(dpr, dpr);
    g.fillStyle = '#0b0e13'; g.fillRect(0, 0, size, size);
    const mix = (t: number, c1: number[], c2: number[]) => `rgb(${c1.map((v, i) => Math.round(v + (c2[i] - v) * t)).join(',')})`;
    const base = [24, 30, 40];
    for (let a = 1; a <= N; a++) for (let b = 1; b <= N; b++) {
      const x = off + (b - 1) * cs, y = off + (a - 1) * cs;
      if (a === b) { g.fillStyle = '#05070a'; g.fillRect(x, y, cs - 1, cs - 1); continue; }
      const v = z(a, b);
      const t = Math.min(1, Math.abs(v) / 3);
      g.fillStyle = v >= 0 ? mix(t, base, [255, 107, 61]) : mix(t, base, [63, 169, 255]);
      g.fillRect(x, y, cs - 1, cs - 1);
    }
    g.fillStyle = '#7d8aa0'; g.font = '10px ui-monospace, Consolas, monospace'; g.textAlign = 'center';
    for (let k = 1; k <= N; k++) if (k === 1 || k % 5 === 0) {
      g.fillText(String(k), off + (k - 0.5) * cs, 14);
      g.textAlign = 'right'; g.fillText(String(k), off - 4, off + (k - 0.5) * cs + 3); g.textAlign = 'center';
    }
    if (focus && focus <= N) {
      g.strokeStyle = '#ffffff'; g.lineWidth = 1.5;
      g.strokeRect(off, off + (focus - 1) * cs - 0.5, cs * N, cs);
      g.strokeRect(off + (focus - 1) * cs - 0.5, off, cs, cs * N);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [counts, focus, N, cs, size]);

  const at = (e: React.MouseEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    const sx = ((e.clientX - r.left) / r.width) * size, sy = ((e.clientY - r.top) / r.height) * size;
    const b = Math.floor((sx - off) / cs) + 1, a = Math.floor((sy - off) / cs) + 1;
    if (a < 1 || b < 1 || a > N || b > N || a === b) return null;
    return { a, b, c: counts[a][b], z: z(a, b), x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const f = focus && focus <= N ? focus : null;
  const comp = f ? Array.from({ length: N }, (_, i) => i + 1).filter((b) => b !== f).map((b) => ({ b, c: counts[f][b], z: z(f, b) })) : [];
  const top = [...comp].sort((x, y) => y.c - x.c || y.z - x.z).slice(0, 10);
  const bottom = [...comp].sort((x, y) => x.c - y.c || x.z - y.z).slice(0, 6);
  const overall = useMemo(() => {
    const l: Cell[] = [];
    for (let a = 1; a <= N; a++) for (let b = a + 1; b <= N; b++) l.push({ a, b, c: counts[a][b], z: 0 });
    return l.sort((x, y) => y.c - x.c).slice(0, 8);
  }, [counts, N]);

  return (
    <div className="pairs">
      <div className="pairs-canvas-wrap" onMouseLeave={() => setHover(null)}>
        <canvas
          ref={canvas}
          style={{ width: '100%', maxWidth: size, aspectRatio: '1 / 1' }}
          onMouseMove={(e) => { const c = at(e); setHover(c ? { cell: c, x: c.x, y: c.y } : null); }}
          onClick={(e) => { const c = at(e); if (c) onFocus(c.a); }}
        />
        {hover && (
          <div className="tip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
            <b>{hover.cell.a} & {hover.cell.b}</b> together {hover.cell.c}× · expected {E.toFixed(2)} · {sign(hover.cell.z)}σ
          </div>
        )}
        <div className="gann-key" style={{ justifyContent: 'flex-start' }}>
          <span style={{ color: '#3fa9ff' }}>■ fewer than expected</span>
          <span style={{ color: '#8592a6' }}>■ as expected</span>
          <span style={{ color: '#ff6b3d' }}>■ more than expected</span>
          <span>(colour saturates at ±3σ · click a row to focus)</span>
        </div>
      </div>
      <div className="gann-side">
        <div className="gann-card">
          <h3>How it is computed</h3>
          <p className="muted tiny">
            Every pair of white balls drawn together in the same draw ({n} draws, {m} whites from {N}). A specific pair is expected n·m(m−1)/(N(N−1)) = <b>{E.toFixed(2)}</b> times (σ ≈ {sd.toFixed(2)}).
            {E < 5 && ' With so few expected co-occurrences, most of the colour is noise.'}
          </p>
        </div>
        {f ? (
          <div className="gann-card">
            <h3>Top companions of {f}</h3>
            <div className="partner-chips">
              {top.map((x) => (
                <button key={x.b} className="pchip" style={{ color: x.z > 1 ? '#ff6b3d' : '#e7ecf3' }} onClick={() => onFocus(x.b)} title={`${sign(x.z)}σ`}>
                  {x.b}<i>×{x.c}</i>
                </button>
              ))}
            </div>
            <h3 style={{ marginTop: 10 }}>Rarest companions</h3>
            <div className="partner-chips">
              {bottom.map((x) => (
                <button key={x.b} className="pchip" style={{ color: '#3fa9ff' }} onClick={() => onFocus(x.b)} title={`${sign(x.z)}σ`}>
                  {x.b}<i>×{x.c}</i>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="gann-card"><p className="muted">Click a row to see a number’s companions.</p></div>
        )}
        <div className="gann-card">
          <h3>Most frequent pairs in window</h3>
          <div className="partner-chips">
            {overall.map((x) => (
              <button key={`${x.a}-${x.b}`} className="pchip" onClick={() => onFocus(x.a)}>
                {x.a}·{x.b}<i>×{x.c}</i>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
