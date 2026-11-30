import { useCallback, useEffect, useMemo, useState } from 'react';
import { GAMES, inEra, type GameData, type GameId } from './games';
import { computeStats, FULL_SCALE_SD, positionsFor, zToCents, type NumberStat, type OrderMode, type PositionStats } from './stats';
import { Gauge, STATE_COLOR, STATE_LABEL } from './Gauge';
import { Chart } from './Chart';
import { GannPanel, type GannLayout } from './GannPanel';
import { gannAngle, gridSize, spiral, crossOf } from './gann';
import { PickBuilder } from './PickBuilder';
import { Backtest } from './Backtest';
import { Trend } from './Trend';
import { Gaps } from './Gaps';
import { Pairs } from './Pairs';
import { gapStats } from './gapStats';
import { DEFAULT_PICK, type PickConfig } from './picks';
import { TopPicksPanel } from './TopPicksPanel';
import { NextDrawBar } from './NextDrawBar';

type WindowMode = 'all' | 'lastN' | 'range';
type SortDir = 'desc' | 'asc' | 'number';
type Tab = 'spectrum' | 'gann' | 'picks' | 'backtest' | 'trend' | 'gaps' | 'pairs';
const TABS: { id: Tab; label: string }[] = [
  { id: 'spectrum', label: 'Spectrum' },
  { id: 'gann', label: 'Gann Square of 9' },
  { id: 'picks', label: 'Pick builder' },
  { id: 'backtest', label: 'Backtest' },
  { id: 'trend', label: 'Trend' },
  { id: 'gaps', label: 'Gaps / overdue' },
  { id: 'pairs', label: 'Pairs' },
];
const AUTO_MS = 10 * 60 * 1000;

const fmtDate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};
const sign = (v: number, digits = 2) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(digits)}`;

export function App() {
  const [game, setGame] = useState<GameId>('lottotexas');
  const [data, setData] = useState<Partial<Record<GameId, GameData>>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [eraId, setEraId] = useState<Record<GameId, string>>({ lottotexas: GAMES.lottotexas.eras[0].id, megamillions: GAMES.megamillions.eras[0].id });
  const [windowMode, setWindowMode] = useState<WindowMode>('all');
  const [lastN, setLastN] = useState(100);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [order, setOrder] = useState<OrderMode>('draw');
  const [tolerance, setTolerance] = useState(1);
  const [posKey, setPosKey] = useState('w0');
  const [selected, setSelected] = useState<Record<string, number>>({});
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [gannLayout, setGannLayout] = useState<GannLayout>('rank');
  const [tab, setTab] = useState<Tab>(() => (new URLSearchParams(location.search).get('tab') as Tab) || 'spectrum');
  const [pickCfg, setPickCfg] = useState<PickConfig>(DEFAULT_PICK);
  const [pairFocus, setPairFocus] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async (g: GameId, refresh = false, quiet = false) => {
    if (!quiet) setLoading(true);
    if (!quiet) setError(null);
    try {
      // auto=1: the server re-downloads only when the cache is older than the latest scheduled draw
      const res = await fetch(`/api/draws/${g}${refresh ? '?refresh=1' : '?auto=1'}`);
      const json: GameData = await res.json();
      if (!res.ok) throw new Error((json as unknown as { error: string }).error || res.statusText);
      setData((d) => {
        const prev = d[g];
        if (prev && json.last > prev.last) {
          const nd = json.draws[json.draws.length - 1];
          setToast(`New ${GAMES[g].name} draw ${nd.date}: ${nd.numbers.join(' ')}${nd.ball ? ` · ${nd.ball}` : ''}`);
        }
        return prev && prev.fetchedAt === json.fetchedAt && prev.last === json.last ? d : { ...d, [g]: json };
      });
    } catch (e) {
      if (!quiet) setError((e as Error).message);
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  // auto-refresh while open: ask the server every 10 minutes (it only re-downloads after a scheduled draw)
  useEffect(() => {
    const id = setInterval(() => (Object.keys(GAMES) as GameId[]).forEach((g) => load(g, false, true)), AUTO_MS);
    return () => clearInterval(id);
  }, [load]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 12000);
    return () => clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    // Top 3 Picks shows both games at once, so load whichever is still missing.
    (Object.keys(GAMES) as GameId[]).forEach((g) => {
      if (!data[g]) load(g, false, g !== game);
    });
  }, [game, data, load]);

  const def = GAMES[game];
  const era = def.eras.find((e) => e.id === eraId[game]) ?? def.eras[0];
  const gd = data[game];
  const effectiveOrder: OrderMode = gd && !gd.drawOrder ? 'sorted' : order;

  const eraDraws = useMemo(() => (gd ? gd.draws.filter((d) => inEra(d, era)) : []), [gd, era]);
  const windowDraws = useMemo(() => {
    if (windowMode === 'lastN') return eraDraws.slice(-Math.max(1, lastN));
    if (windowMode === 'range') return eraDraws.filter((d) => (!from || d.date >= from) && (!to || d.date <= to));
    return eraDraws;
  }, [eraDraws, windowMode, lastN, from, to]);

  const positions = useMemo(() => positionsFor(era, effectiveOrder), [era, effectiveOrder]);
  const allStats = useMemo(() => positions.map((p) => computeStats(p, windowDraws, tolerance)), [positions, windowDraws, tolerance]);
  const stats: PositionStats | undefined = allStats.find((s) => s.pos.key === posKey) ?? allStats[0];

  const outOfRange = useMemo(
    () => eraDraws.filter((d) => d.numbers.slice(0, era.whiteCount).some((n) => n > era.whiteMax) || (era.bonus?.from === 'ball' && (d.ball ?? 0) > era.bonus.max)).length,
    [eraDraws, era],
  );

  const selKey = `${game}:${era.id}:${effectiveOrder}:${stats?.pos.key}`;
  const selN = selected[selKey] ?? stats?.numbers[0]?.n ?? null;
  const sel: NumberStat | undefined = stats?.numbers.find((x) => x.n === selN);
  const select = (n: number) => setSelected((s) => ({ ...s, [selKey]: n }));

  const sorted = useMemo(() => {
    if (!stats) return [];
    const a = [...stats.numbers];
    if (sortDir === 'asc') a.sort((x, y) => x.count - y.count || x.z - y.z || x.n - y.n);
    if (sortDir === 'number') a.sort((x, y) => x.n - y.n);
    return a;
  }, [stats, sortDir]);

  // Rank layout follows the list's sort order; the plain 1→N sort has no frequency rank, so it falls back to hot→cold.
  const gannOrdered = useMemo(() => (sortDir === 'number' && stats ? [...stats.numbers] : sorted), [sorted, sortDir, stats]);
  const gannOrderLabel = sortDir === 'asc' ? 'cold → hot' : sortDir === 'number' ? 'hot → cold (1→N sort has no rank)' : 'hot → cold';
  const gannP = selN === null ? null : gannLayout === 'number' ? selN : gannOrdered.findIndex((x) => x.n === selN) + 1 || null;
  const gannCell = useMemo(() => {
    if (gannP === null || !stats) return null;
    const k = gridSize(gannLayout === 'number' ? stats.pos.max : gannOrdered.length);
    return crossOf(spiral(k)[gannP - 1] ?? { x: 1, y: 2 });
  }, [gannP, stats, gannLayout, gannOrdered]);

  const gaps = useMemo(() => (stats ? gapStats(stats.pos, windowDraws) : new Map()), [stats, windowDraws]);
  const selGap = sel ? gaps.get(sel.n) : undefined;
  const isWhitePos = stats ? stats.pos.kind !== 'bonus' : false;
  const focusPair = isWhitePos ? selN : pairFocus ?? 1;

  const tolCents = zToCents(tolerance);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!stats || (e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'SELECT') return;
      const idx = sorted.findIndex((x) => x.n === selN);
      if (e.key === 'ArrowRight' && idx < sorted.length - 1) select(sorted[idx + 1].n);
      if (e.key === 'ArrowLeft' && idx > 0) select(sorted[idx - 1].n);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const pi = allStats.findIndex((s) => s.pos.key === stats.pos.key);
        const ni = e.key === 'ArrowDown' ? Math.min(allStats.length - 1, pi + 1) : Math.max(0, pi - 1);
        setPosKey(allStats[ni].pos.key);
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="app" style={{ ['--accent' as string]: def.accent }}>
      <header className="top">
        <div className="brand">
          <div className="logo">
            <span className="flat">♭</span>
            <span className="fork">𝄞</span>
            <span className="sharp">♯</span>
          </div>
          <div>
            <h1>Lotto Tuner</h1>
            <p className="tag">Chromatic frequency tuner for winning numbers</p>
          </div>
        </div>
        <div className="game-switch" role="tablist">
          {(Object.keys(GAMES) as GameId[]).map((g) => (
            <button key={g} role="tab" aria-selected={g === game} className={g === game ? 'on' : ''} onClick={() => setGame(g)}>
              {GAMES[g].name}
            </button>
          ))}
        </div>
        <div className="source">
          {gd ? (
            <>
              <div>
                <b>{gd.count.toLocaleString()}</b> draws · {fmtDate(gd.first)} → <b>{fmtDate(gd.last)}</b>
              </div>
              <div className="muted">
                <a href={gd.sourceUrl} target="_blank" rel="noreferrer">{gd.source}</a> · fetched {new Date(gd.fetchedAt).toLocaleString()}
              </div>
            </>
          ) : (
            <div className="muted">{loading ? 'Loading draw history…' : 'No data yet'}</div>
          )}
          <button className="refresh" onClick={() => load(game, true)} disabled={loading}>
            {loading ? '⟳ Fetching…' : '⟳ Refresh'}
          </button>
        </div>
      </header>

      <NextDrawBar data={data} selected={game} onSelect={setGame} />

      {toast && <div className="toast" onClick={() => setToast(null)}>🔔 {toast}</div>}
      {error && <div className="alert">Could not load {def.name}: {error}</div>}
      {gd?.warning && <div className="alert">{gd.warning}</div>}
      {gd && !gd.drawOrder && <div className="alert soft">This source lists white balls in ascending order only, so “Sorted” mode is used.</div>}
      {outOfRange > 0 && <div className="alert">{outOfRange} draws in this era have numbers outside {era.whiteCount}/{era.whiteMax}; check the era dates.</div>}

      <TopPicksPanel data={data} />

      <section className="controls">
        <label>
          <span>Matrix era</span>
          <select value={era.id} onChange={(e) => setEraId((s) => ({ ...s, [game]: e.target.value }))}>
            {def.eras.map((e) => (
              <option key={e.id} value={e.id}>{e.label}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Window</span>
          <div className="seg">
            {(['all', 'lastN', 'range'] as WindowMode[]).map((m) => (
              <button key={m} className={windowMode === m ? 'on' : ''} onClick={() => setWindowMode(m)}>
                {m === 'all' ? 'Whole era' : m === 'lastN' ? 'Last N' : 'Dates'}
              </button>
            ))}
          </div>
        </label>
        {windowMode === 'lastN' && (
          <label>
            <span>Last {lastN} draws</span>
            <input type="range" min={10} max={Math.max(10, eraDraws.length)} value={Math.min(lastN, Math.max(10, eraDraws.length))} onChange={(e) => setLastN(Number(e.target.value))} />
          </label>
        )}
        {windowMode === 'range' && (
          <label>
            <span>From / to</span>
            <div className="dates">
              <input type="date" value={from} min={era.start} max={era.end ?? undefined} onChange={(e) => setFrom(e.target.value)} />
              <input type="date" value={to} min={era.start} max={era.end ?? undefined} onChange={(e) => setTo(e.target.value)} />
            </div>
          </label>
        )}
        <label>
          <span>Ball order</span>
          <div className="seg">
            <button className={effectiveOrder === 'draw' ? 'on' : ''} disabled={gd ? !gd.drawOrder : false} onClick={() => setOrder('draw')} title="Ball 1 = first ball out of the machine">
              Draw order
            </button>
            <button className={effectiveOrder === 'sorted' ? 'on' : ''} onClick={() => setOrder('sorted')} title="Ball 1 = lowest number on the ticket">
              Sorted
            </button>
          </div>
        </label>
        <label className="tol">
          <span>
            Tuning tolerance <b>±{tolerance.toFixed(2)}σ</b> <em>(±{tolCents.toFixed(0)}¢)</em>
          </span>
          <input type="range" min={0.25} max={3} step={0.05} value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))} />
        </label>
        <div className="window-info">
          <b>{windowDraws.length.toLocaleString()}</b> draws analysed
          {windowDraws.length > 0 && (
            <div className="muted">
              {fmtDate(windowDraws[0].date)} → {fmtDate(windowDraws[windowDraws.length - 1].date)}
            </div>
          )}
        </div>
      </section>

      {gd && windowDraws.length > 0 && stats && (
        <>
          <section className="strings">
            {allStats.map((s) => {
              const top = s.numbers[0];
              const isOn = s.pos.key === stats.pos.key;
              const k = `${game}:${era.id}:${effectiveOrder}:${s.pos.key}`;
              const shown = s.numbers.find((x) => x.n === selected[k]) ?? top;
              return (
                <button key={s.pos.key} className={`string-card ${isOn ? 'on' : ''} kind-${s.pos.kind}`} onClick={() => setPosKey(s.pos.key)}>
                  <div className="peg">{s.pos.short}</div>
                  <Gauge size="sm" idPrefix={`m-${s.pos.key}`} cents={shown?.cents ?? null} tolCents={tolCents} state={shown?.state ?? null} value={shown ? String(shown.n) : ''} sub={shown ? `${shown.count} hits · ${sign(shown.z)}σ` : ''} />
                  <div className="mini-counts">
                    <span style={{ color: STATE_COLOR.flat }}>♭{s.counts.flat}</span>
                    <span style={{ color: STATE_COLOR.tuned }}>●{s.counts.tuned}</span>
                    <span style={{ color: STATE_COLOR.sharp }}>♯{s.counts.sharp}</span>
                  </div>
                </button>
              );
            })}
          </section>

          <section className="main">
            <div className="tuner-panel">
              <h2>
                {stats.pos.label} <span className="muted">· 1–{stats.pos.max}</span>
              </h2>
              <Gauge
                idPrefix="big"
                cents={sel?.cents ?? null}
                tolCents={tolCents}
                state={sel?.state ?? null}
                value={sel ? String(sel.n) : '–'}
                sub={sel ? `${STATE_LABEL[sel.state]}  ${sign(sel.cents, 0)}¢` : ''}
                gapCents={selGap ? zToCents(selGap.z) : null}
                gapText={selGap ? `gap ${selGap.neverHit ? '≥' : ''}${selGap.current} draws · exp ${selGap.expectedGap.toFixed(1)} · ${sign(selGap.z)}σ` : undefined}
              />
              {sel && (
                <div className="readouts">
                  <div><span>Hits</span><b>{sel.count}</b></div>
                  <div><span>Expected (in tune)</span><b>{sel.expected.toFixed(1)}</b></div>
                  <div><span>Deviation</span><b style={{ color: STATE_COLOR[sel.state] }}>{sign(sel.z)}σ</b></div>
                  <div><span>vs expected</span><b>{sign(sel.pct, 1)}%</b></div>
                  {selGap && (
                    <div><span>Gap (amber needle)</span><b style={{ color: '#ffb347' }}>{selGap.current} draws · {sign(selGap.z)}σ</b></div>
                  )}
                  {selGap && (
                    <div><span>Avg / max gap</span><b>{selGap.avgGap === null ? '–' : selGap.avgGap.toFixed(1)} / {selGap.maxGap}</b></div>
                  )}
                  <div><span>Last hit</span><b>{sel.lastSeenDate ? `${fmtDate(sel.lastSeenDate)} (${sel.lastSeenAgo} draws ago)` : 'never in window'}</b></div>
                  <div><span>Rank</span><b>#{stats.numbers.findIndex((x) => x.n === sel.n) + 1} of {stats.numbers.length}</b></div>
                  {gannP !== null && (
                    <>
                      <div><span>Gann angle ({gannLayout === 'rank' ? `rank #${gannP}` : `n=${gannP}`})</span><b>{gannAngle(gannP).toFixed(1)}°</b></div>
                      <div><span>Square of 9 cell</span><b>{gannCell === 'center' ? 'centre' : gannCell === 'off' ? 'off-cross' : `${gannCell} cross`}</b></div>
                    </>
                  )}
                </div>
              )}
              <div className="string-health">
                Whole-string check: χ² = {stats.chi2.toFixed(1)}, df {stats.df}, p = {stats.pValue < 0.001 ? '<0.001' : stats.pValue.toFixed(3)}{' '}
                <span className="muted">
                  {stats.pos.kind === 'pooled' ? '(approximate for pooled balls) ' : ''}
                  {stats.pValue < 0.05 ? '— spread is wider than chance would usually give' : '— consistent with a fair, random draw'}
                </span>
              </div>
            </div>

            <div className="list-panel">
              <div className="list-head">
                <h2>Numbers sorted by frequency</h2>
                <div className="seg small">
                  <button className={sortDir === 'desc' ? 'on' : ''} onClick={() => setSortDir('desc')}>Hot → cold</button>
                  <button className={sortDir === 'asc' ? 'on' : ''} onClick={() => setSortDir('asc')}>Cold → hot</button>
                  <button className={sortDir === 'number' ? 'on' : ''} onClick={() => setSortDir('number')}>1 → {stats.pos.max}</button>
                </div>
              </div>
              <div className="legend">
                <span style={{ color: STATE_COLOR.sharp }}>♯ Sharp: above +{tolerance.toFixed(2)}σ (hot) · {stats.counts.sharp}</span>
                <span style={{ color: STATE_COLOR.tuned }}>● Tuned: within ±{tolerance.toFixed(2)}σ · {stats.counts.tuned}</span>
                <span style={{ color: STATE_COLOR.flat }}>♭ Flat: below −{tolerance.toFixed(2)}σ (cold) · {stats.counts.flat}</span>
              </div>
              <div className="chips">
                {sorted.map((x) => (
                  <button
                    key={x.n}
                    className={`chip st-${x.state} ${x.n === selN ? 'sel' : ''}`}
                    onClick={() => select(x.n)}
                    title={`${x.n}: ${x.count} hits, expected ${x.expected.toFixed(1)}, ${sign(x.z)}σ (${sign(x.pct, 1)}%)`}
                  >
                    <span className="num">{x.n}</span>
                    <span className="cnt">{x.count}</span>
                    <span className="dev">{sign(x.z, 1)}σ</span>
                    <span className="meter">
                      <i style={{ left: `${50 + x.cents}%` }} />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </section>

          <nav className="tabs" role="tablist">
            {TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </nav>
          {tab === 'spectrum' && (
            <section className="chart-panel tabbed">
              <h2>
                Spectrum · {stats.pos.label} <span className="muted">bars = hits, line = in-tune reference, shaded = ±{tolerance.toFixed(2)}σ band</span>
              </h2>
              <Chart stats={stats} tolerance={tolerance} selected={selN} onSelect={select} />
            </section>
          )}
          {tab === 'gann' && (
            <GannPanel stats={stats} ordered={gannOrdered} orderLabel={gannOrderLabel} layout={gannLayout} setLayout={setGannLayout} selN={selN} onSelect={select} />
          )}
          {tab === 'picks' && (
            <section className="chart-panel tabbed">
              <h2>Pick builder <span className="muted">· tickets from the current tuner states ({era.label.split(' · ')[0]}, {windowDraws.length} draws, ±{tolerance.toFixed(2)}σ)</span></h2>
              <PickBuilder gameName={def.name} era={era} allStats={allStats} order={effectiveOrder} cfg={pickCfg} setCfg={setPickCfg} draws={windowDraws.length} />
            </section>
          )}
          {tab === 'backtest' && (
            <section className="chart-panel tabbed">
              <h2>Walk-forward backtest <span className="muted">· {def.name}, {era.label.split(' · ')[0]}</span></h2>
              <Backtest era={era} eraDraws={eraDraws} windowDraws={windowDraws} order={effectiveOrder} tolerance={tolerance} cfg={pickCfg} />
            </section>
          )}
          {tab === 'trend' && (
            <section className="chart-panel tabbed">
              <h2>Trend · rolling deviation <span className="muted">· {stats.pos.label}, number {selN}</span></h2>
              <Trend stats={stats} draws={windowDraws} tolerance={tolerance} selN={selN} onSelect={select} />
            </section>
          )}
          {tab === 'gaps' && (
            <section className="chart-panel tabbed">
              <h2>Gap / overdue tracker <span className="muted">· {stats.pos.label}</span></h2>
              <Gaps stats={stats} gaps={gaps} selN={selN} onSelect={select} />
            </section>
          )}
          {tab === 'pairs' && (
            <section className="chart-panel tabbed">
              <h2>Pairs / companions <span className="muted">· white balls drawn together, {windowDraws.length} draws</span></h2>
              <Pairs era={era} draws={windowDraws} focus={focusPair} onFocus={(n) => (isWhitePos && stats.numbers.some((x) => x.n === n) ? select(n) : setPairFocus(n))} />
            </section>
          )}
        </>
      )}

      <footer>
        <p>
          <b>How the tuning works.</b> For each ball the "in tune" pitch is the count a fair draw is expected to give:
          draw-order balls and the {era.bonus?.label ?? 'bonus ball'} use draws ÷ pool size; sorted balls use the exact order-statistic
          probability of that number being the k-th lowest of {era.whiteCount} drawn from {era.whiteMax}; the pooled view uses draws × {era.whiteCount}/{era.whiteMax}.
          Deviation is measured in binomial standard deviations (σ = √(n·p·(1−p))). The needle face spans ±{FULL_SCALE_SD}σ = ±50 cents.
          Use ← → to step through numbers, ↑ ↓ to change balls.
        </p>
        <p className="muted">
          Lottery draws are independent random events. Hot or cold numbers describe the past and do not change the odds of any future draw. Data comes from official published results; always check winning numbers with the lottery.
        </p>
      </footer>
    </div>
  );
}
