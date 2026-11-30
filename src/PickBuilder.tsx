import { useMemo, useState } from 'react';
import type { Era } from './games';
import type { OrderMode, PositionStats, TuneState } from './stats';
import { STATE_COLOR } from './Gauge';
import { gannAllowed, makeTicket, sourceFromStats, whiteRules, type PickConfig, type Preset, type StateRule, type Ticket } from './picks';
import { makeRng } from './rng';
import { download } from './util';

interface Props {
  gameName: string;
  era: Era;
  allStats: PositionStats[];
  order: OrderMode;
  cfg: PickConfig;
  setCfg: (c: PickConfig) => void;
  draws: number;
}

const PRESETS: { id: Preset; label: string }[] = [
  { id: 'sharp', label: '♯ All sharp' },
  { id: 'tuned', label: '● All tuned' },
  { id: 'flat', label: '♭ All flat' },
  { id: 'mix', label: 'Custom mix' },
  { id: 'random', label: '🎲 Random' },
];
const RULES: StateRule[] = ['sharp', 'tuned', 'flat', 'any'];
const GLYPH: Record<TuneState, string> = { sharp: '♯', tuned: '●', flat: '♭' };

export function PickBuilder({ gameName, era, allStats, order, cfg, setCfg, draws }: Props) {
  const [run, setRun] = useState(0);
  const [copied, setCopied] = useState(false);
  const set = (p: Partial<PickConfig>) => setCfg({ ...cfg, ...p });
  const m = era.whiteCount;
  const mixTotal = cfg.mix.sharp + cfg.mix.tuned + cfg.mix.flat;
  const allowed = useMemo(() => gannAllowed(era, cfg.gann, cfg.gannAnchor), [era, cfg.gann, cfg.gannAnchor]);

  const tickets: Ticket[] = useMemo(() => {
    const src = sourceFromStats(allStats);
    const rng = makeRng(`${cfg.seed}|${run}`);
    const out: Ticket[] = [];
    const seen = new Set<string>();
    for (let i = 0, tries = 0; out.length < cfg.tickets && tries < cfg.tickets * 20; tries++) {
      const t = makeTicket(rng, src, cfg, era, allowed);
      const key = [...t.whites].sort((a, b) => a - b).join('-') + '|' + (t.bonus ?? '');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(t);
      i++;
    }
    return out;
  }, [allStats, cfg, era, allowed, run]);

  const text = tickets
    .map((t, i) => `#${i + 1}: ${t.whites.map((n) => String(n).padStart(2, '0')).join(' ')}${t.bonus !== undefined ? `  ${era.bonus!.short} ${String(t.bonus).padStart(2, '0')}` : ''}`)
    .join('\n');
  const csv = () => {
    const head = [...Array.from({ length: m }, (_, i) => `ball${i + 1}`), ...Array.from({ length: m }, (_, i) => `ball${i + 1}_state`)];
    if (era.bonus) head.push(era.bonus.label.toLowerCase().replace(' ', '_'), 'bonus_state');
    const rows = tickets.map((t) => [...t.whites, ...t.whiteStates, ...(t.bonus !== undefined ? [t.bonus, t.bonusState] : [])].join(','));
    return [head.join(','), ...rows].join('\n');
  };
  const copy = async () => {
    const full = `${gameName} picks (Lotto Tuner · ${cfg.preset} · seed ${cfg.seed}#${run})\n${text}`;
    try {
      await navigator.clipboard.writeText(full);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = full;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const avail = (states: (TuneState | null)[]) => {
    const c = { sharp: 0, tuned: 0, flat: 0 };
    states.forEach((s, n) => s && (!allowed || allowed.has(n)) && c[s]++);
    return c;
  };
  const src = sourceFromStats(allStats);
  const rules = whiteRules(cfg, m);
  const relaxed = tickets.reduce((a, t) => a + t.relaxed, 0);

  return (
    <div className="pb">
      <div className="pb-controls">
        <div className="pb-group">
          <span className="lbl">Strategy</span>
          <div className="seg small">
            {PRESETS.map((p) => (
              <button key={p.id} className={cfg.preset === p.id ? 'on' : ''} onClick={() => set({ preset: p.id })}>
                {p.label}
              </button>
            ))}
          </div>
          {cfg.preset === 'mix' && (
            <div className="mix">
              {(['sharp', 'tuned', 'flat'] as const).map((s) => (
                <label key={s} style={{ color: STATE_COLOR[s] }}>
                  {GLYPH[s]} {s}
                  <input type="number" min={0} max={m} value={cfg.mix[s]} onChange={(e) => set({ mix: { ...cfg.mix, [s]: Math.max(0, Math.min(m, Number(e.target.value) || 0)) } })} />
                </label>
              ))}
              <span className={mixTotal > m ? 'warn' : 'muted'}>
                {mixTotal}/{m} whites{mixTotal < m ? ` · ${m - mixTotal} any` : mixTotal > m ? ' · extra ignored' : ''}
              </span>
            </div>
          )}
        </div>
        <div className="pb-group">
          <span className="lbl">White balls from</span>
          <div className="seg small">
            <button className={cfg.scope === 'ball' ? 'on' : ''} onClick={() => set({ scope: 'ball' })} title="Each ball position uses its own tuner states">
              Per ball ({order === 'draw' ? 'draw order' : 'sorted'})
            </button>
            <button className={cfg.scope === 'pool' ? 'on' : ''} onClick={() => set({ scope: 'pool' })} title="Uses the pooled all-white-balls states">
              Pooled whites
            </button>
          </div>
        </div>
        {era.bonus && (
          <div className="pb-group">
            <span className="lbl">{era.bonus.label} rule</span>
            <div className="seg small">
              {RULES.map((r) => (
                <button key={r} className={cfg.bonusRule === r ? 'on' : ''} onClick={() => set({ bonusRule: r })}>
                  {r === 'any' ? 'any' : `${GLYPH[r as TuneState]} ${r}`}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="pb-group">
          <span className="lbl">Gann filter (whites)</span>
          <div className="row">
            <select value={cfg.gann} onChange={(e) => set({ gann: e.target.value as PickConfig['gann'] })}>
              <option value="none">None</option>
              <option value="cardinal">On cardinal cross ✚</option>
              <option value="ordinal">On ordinal cross ✕</option>
              <option value="cross">On either cross</option>
              <option value="partners">Harmonic partners of…</option>
            </select>
            {cfg.gann === 'partners' && (
              <input type="number" min={1} max={era.whiteMax} value={cfg.gannAnchor} onChange={(e) => set({ gannAnchor: Math.max(1, Math.min(era.whiteMax, Number(e.target.value) || 1)) })} />
            )}
          </div>
          {allowed && <span className="muted tiny">{allowed.size} numbers allowed: {[...allowed].sort((a, b) => a - b).join(' ')}</span>}
        </div>
        <div className="pb-group">
          <span className="lbl">Tickets · seed</span>
          <div className="row">
            <input type="number" min={1} max={100} value={cfg.tickets} onChange={(e) => set({ tickets: Math.max(1, Math.min(100, Number(e.target.value) || 1)) })} />
            <input type="text" value={cfg.seed} onChange={(e) => { set({ seed: e.target.value }); setRun(0); }} style={{ width: 130 }} />
            <button className="btn" onClick={() => setRun((r) => r + 1)}>⟳ Re-roll</button>
          </div>
        </div>
      </div>

      <div className="pb-avail">
        {cfg.scope === 'ball'
          ? src.whites.map((st, i) => {
              const c = avail(st);
              return (
                <span key={i}>
                  B{i + 1}: <b style={{ color: STATE_COLOR.sharp }}>♯{c.sharp}</b> <b style={{ color: STATE_COLOR.tuned }}>●{c.tuned}</b> <b style={{ color: STATE_COLOR.flat }}>♭{c.flat}</b>
                </span>
              );
            })
          : (() => {
              const c = avail(src.pool);
              return (
                <span>
                  Pool: <b style={{ color: STATE_COLOR.sharp }}>♯{c.sharp}</b> <b style={{ color: STATE_COLOR.tuned }}>●{c.tuned}</b> <b style={{ color: STATE_COLOR.flat }}>♭{c.flat}</b>
                </span>
              );
            })()}
        {src.bonus && (() => {
          const c = { sharp: 0, tuned: 0, flat: 0 };
          src.bonus.forEach((st) => st && c[st]++);
          return (
            <span>
              {era.bonus!.short}: <b style={{ color: STATE_COLOR.sharp }}>♯{c.sharp}</b> <b style={{ color: STATE_COLOR.tuned }}>●{c.tuned}</b> <b style={{ color: STATE_COLOR.flat }}>♭{c.flat}</b>
            </span>
          );
        })()}
        <span className="muted">rules per ticket: {rules.join(' · ')} (shuffled across balls) · states from {draws} draws</span>
      </div>

      <div className="tickets">
        {tickets.map((t, i) => (
          <div key={i} className="ticket">
            <span className="tno">#{i + 1}</span>
            {t.whites.map((n, j) => (
              <span key={j} className={`ball st-${t.whiteStates[j]}`} title={`${cfg.scope === 'ball' ? `Ball ${j + 1}` : 'white'} · ${t.whiteStates[j]}`}>
                {n}
              </span>
            ))}
            {t.bonus !== undefined && (
              <span className={`ball bonus st-${t.bonusState}`} title={`${era.bonus!.label} · ${t.bonusState}`}>
                {t.bonus}
              </span>
            )}
          </div>
        ))}
      </div>
      {relaxed > 0 && <div className="alert soft">{relaxed} slot(s) had no number left in the requested state (after the Gann filter / no duplicates), so a number from the same ball in any state was used.</div>}
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn" onClick={copy}>{copied ? '✓ Copied' : '⧉ Copy to clipboard'}</button>
        <button className="btn" onClick={() => download(`lotto-tuner-${gameName.replace(/\s+/g, '-').toLowerCase()}-picks.csv`, csv())}>⤓ Export CSV</button>
        <span className="muted tiny">Same seed + settings + data → same tickets. Picks are for fun: every combination has exactly the same odds.</span>
      </div>
    </div>
  );
}
