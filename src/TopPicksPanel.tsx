import { useMemo, useState } from 'react';
import { GAMES, inEra, type GameData, type GameId } from './games';
import { STATE_COLOR } from './Gauge';
import { formatTopPickLine, makeGameTopPicks, type GameTopPicks, type TopPick } from './makeTopPicks';
import { fmtDate } from './util';

interface Props {
  data: Partial<Record<GameId, GameData>>;
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

function ticketBlock(g: GameTopPicks): string {
  const head = `${g.name} · as of ${g.asOf} · current era, ±${g.tolerance}σ, ${g.order} order, whole era (${g.draws} draws)`;
  const lines = [
    head,
    'Frequency picks:',
    ...g.picks.map((p) => `${p.label}: ${formatTopPickLine(p)}`),
    'Gann Square of 9 picks (Number-layout crosses):',
    ...(g.gannPicks ?? []).map((p) => `${p.label}: ${formatTopPickLine(p)}`),
  ];
  return lines.join('\n');
}

export function TopPicksPanel({ data }: Props) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (key: string, text: string) => {
    await copyText(text);
    setCopied(key);
    setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
  };

  const results = useMemo(() => {
    return (Object.keys(GAMES) as GameId[]).map((id) => {
      const def = GAMES[id];
      const gd = data[id];
      if (!gd) return { id, name: def.name, status: 'loading' as const, picks: null };
      const era = def.eras[0];
      const draws = gd.draws.filter((d) => inEra(d, era));
      const order = gd.drawOrder ? 'draw' : 'sorted';
      const picks = makeGameTopPicks({ game: id, name: def.name, era, draws, order });
      return { id, name: def.name, status: picks ? ('ready' as const) : ('empty' as const), picks };
    });
  }, [data]);

  const bothReady = results.every((r) => r.picks);
  const allText = results
    .filter((r) => r.picks)
    .map((r) => ticketBlock(r.picks!))
    .join('\n\n');

  return (
    <section className="top3">
      <div className="top3-head">
        <div>
          <h2>Top Picks</h2>
          <p className="top3-settings">
            Current matrix era, whole era, ±1σ tolerance, draw-order states (sorted if the source has no draw order). These do not follow the era / window / tolerance controls below, so they stay the same until a new draw is published. Frequency picks use every number in the pool; Gann picks are chosen only from numbers that sit on the Square of 9 cardinal or ordinal cross in the <b>Number layout</b> (1 at the centre counts as a cardinal/centre cell).
          </p>
        </div>
        <button className="btn" disabled={!bothReady} onClick={() => bothReady && copy('all', allText)}>
          {copied === 'all' ? '✓ Copied both games' : '⧉ Copy all'}
        </button>
      </div>
      <div className="top3-games">
        {results.map((r) => (
          <article key={r.id} className="top3-game">
            <div className="top3-game-head">
              <h3>{r.name}</h3>
              {r.picks && (
                <>
                  <span className="muted">
                    as of {fmtDate(r.picks.asOf)} · {r.picks.draws.toLocaleString()} draws
                  </span>
                  <button className="btn" onClick={() => copy(r.id, ticketBlock(r.picks!))}>
                    {copied === r.id ? '✓ Copied' : '⧉ Copy'}
                  </button>
                </>
              )}
            </div>
            {!r.picks && <p className="muted">{r.status === 'loading' ? `Loading ${r.name}…` : `No draws in the current era for ${r.name}.`}</p>}
            {r.picks && (
              <>
                <h4 className="top3-group">Frequency picks</h4>
                {r.picks.picks.map((p) => (
                  <PickRow key={p.id} game={r.id} pick={p} bonusLabel={GAMES[r.id].eras[0].bonus?.short} copied={copied} onCopy={(t) => copy(`${r.id}:${p.id}`, t)} />
                ))}
                <h4 className="top3-group">
                  Gann Square of 9 picks
                  <span className="muted">
                    {r.picks.gannCandidates.whites} cross numbers in 1–{r.picks.gannCandidates.whiteMax}
                    {r.picks.gannCandidates.bonus ? ` · ${r.picks.gannCandidates.bonus} on the Mega/Bonus 1–${r.picks.gannCandidates.bonusMax} grid` : ''}
                  </span>
                </h4>
                {r.picks.gannPicks.map((p) => (
                  <PickRow key={p.id} game={r.id} pick={p} bonusLabel={GAMES[r.id].eras[0].bonus?.short} copied={copied} onCopy={(t) => copy(`${r.id}:${p.id}`, t)} />
                ))}
              </>
            )}
          </article>
        ))}
      </div>
      <p className="top3-note">
        These tickets have <b>no predictive value</b>. A walk-forward backtest of frequency and Gann sharp / tuned / flat strategies on the same data was no better than random — every combination has exactly the same odds. ✚ = cardinal cross (or the centre), ✕ = ordinal cross.
      </p>
    </section>
  );
}

function PickRow({
  game,
  pick,
  bonusLabel,
  copied,
  onCopy,
}: {
  game: string;
  pick: TopPick;
  bonusLabel?: string;
  copied: string | null;
  onCopy: (text: string) => void;
}) {
  const key = `${game}:${pick.id}`;
  const line = formatTopPickLine(pick);
  return (
    <div className="top3-row">
      <div className="top3-label">
        <b>{pick.label}</b>
      </div>
      <div className="top3-balls">
        {pick.whites.map((w) => (
          <span key={w.n} className={`ball st-${w.state}`} title={ballTitle(w)}>
            {w.n}
            <CrossMark cross={w.cross} />
          </span>
        ))}
        {pick.bonus && (
          <span className="bonus-wrap">
            <span className={`ball bonus st-${pick.bonus.state}`} title={`${bonusLabel ?? 'Bonus'} ${ballTitle(pick.bonus)}`}>
              {pick.bonus.n}
              <CrossMark cross={pick.bonus.cross} />
            </span>
            <i>{bonusLabel ?? 'Bonus'}</i>
          </span>
        )}
      </div>
      <button className="btn" onClick={() => onCopy(`${pick.label}: ${line}`)}>
        {copied === key ? '✓ Copied' : '⧉ Copy'}
      </button>
      <p className="top3-why">{pick.rationale}</p>
    </div>
  );
}

function ballTitle(w: TopPick['whites'][number]) {
  const xz = `${w.n} · ${w.state} · ${w.z >= 0 ? '+' : '−'}${Math.abs(w.z).toFixed(2)}σ`;
  const gap = w.gapZ !== undefined ? ` · gap ${w.gapZ >= 0 ? '+' : '−'}${Math.abs(w.gapZ).toFixed(2)}σ` : '';
  const cr = w.cross ? ` · ${w.cross === 'ordinal' ? '✕ ordinal' : '✚ cardinal'} cross` : '';
  const fb = w.fallback ? ' · pooled fallback' : '';
  return xz + gap + cr + fb;
}

function CrossMark({ cross }: { cross?: 'cardinal' | 'ordinal' }) {
  if (!cross) return null;
  return (
    <em className={`xmark xmark-${cross}`} aria-hidden="true">
      {cross === 'ordinal' ? '✕' : '✚'}
    </em>
  );
}
