import { useEffect, useState } from 'react';
import { GAMES, type GameData, type GameId } from './games';
import { DRAW_SCHEDULES, formatCountdown, formatDrawWhen, nextDrawInfo } from './drawSchedule';

export interface JackpotInfo {
  game: GameId;
  annuity: number | null;
  annuityLabel: string | null;
  cash: number | null;
  cashLabel: string | null;
  forDate: string | null;
  source: string | null;
  sourceUrl: string | null;
  fetchedAt: string | null;
  fromCache?: boolean;
  warning?: string;
  line: string;
  asOf?: string | null;
}

interface Props {
  data: Partial<Record<GameId, GameData>>;
  selected: GameId;
  onSelect: (g: GameId) => void;
}

function formatAsOf(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const fmt = (tz: string) =>
    new Intl.DateTimeFormat('en-US', { timeZone: tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).format(d);
  return `${fmt('America/New_York')} ET`;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Calendar date of a draw (YYYY-MM-DD), independent of the viewer's time zone. */
function formatResultDate(ymd: string) {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

export function NextDrawBar({ data, selected, onSelect }: Props) {
  const [now, setNow] = useState(() => new Date());
  const [jackpots, setJackpots] = useState<Partial<Record<GameId, JackpotInfo>>>({});

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      await Promise.all(
        (Object.keys(GAMES) as GameId[]).map(async (id) => {
          try {
            const res = await fetch(`/api/jackpot/${id}`);
            const json = (await res.json()) as JackpotInfo;
            if (!res.ok || cancelled) return;
            setJackpots((prev) => ({ ...prev, [id]: json }));
          } catch {
            /* leave this game's jackpot unset; the card will show n/a */
          }
        }),
      );
    };
    load();
    const id = setInterval(load, 10 * 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  const games = (Object.keys(GAMES) as GameId[]).map((id) => {
    const info = nextDrawInfo(id, data[id]?.last, now);
    const when = info.next ? formatDrawWhen(info.next.at) : null;
    const countdown = info.next ? formatCountdown(info.next.at.getTime() - now.getTime()) : null;
    const latest = data[id]?.draws?.at(-1) ?? null;
    const whites = latest?.numbers ?? [];
    return { id, name: GAMES[id].name, sched: DRAW_SCHEDULES[id], info, when, countdown, jackpot: jackpots[id], latest, whites };
  });

  return (
    <section className="nextdraw" aria-label="Next draw dates, estimated jackpots, and latest results">
      {games.map((g) => {
        const jp = g.jackpot;
        const showAsOf = !!(jp?.warning && jp.asOf);
        const title = [
          jp?.line ?? 'Jackpot: n/a',
          jp?.source ? `Source: ${jp.source}` : null,
          showAsOf ? `As of ${formatAsOf(jp!.asOf!)}` : null,
        ]
          .filter(Boolean)
          .join(' · ');
        return (
          <button
            key={g.id}
            className={`nextdraw-card ${g.id === selected ? 'on' : ''}`}
            onClick={() => onSelect(g.id)}
            title={`${g.sched.dayNames} · ${g.sched.timeLabelCT}${jp?.source ? ` · ${jp.source}` : ''}`}
          >
            <div className="nextdraw-kicker">
              Next {g.name} draw
              {g.info.resultsPending && <span className="pending">results pending</span>}
            </div>
            {g.when && g.countdown ? (
              <div className="nextdraw-when">
                <b>
                  {g.when.weekday}, {g.when.date}
                </b>
                <span className="nextdraw-times">
                  {g.when.ct} <span className="muted">/ {g.when.et}</span>
                </span>
                <span className="countdown">{g.countdown}</span>
              </div>
            ) : (
              <div className="muted">Schedule unavailable</div>
            )}
            <div className="nextdraw-jackpot" title={title}>
              {jp?.annuityLabel ? (
                <>
                  <span className="jp-label">Est. jackpot</span>
                  <b>{jp.annuityLabel}</b>
                  {jp.cashLabel && <span className="jp-cash">{jp.cashLabel} cash</span>}
                  {showAsOf && <span className="jp-asof">as of {formatAsOf(jp.asOf!)}</span>}
                </>
              ) : jp ? (
                <span className="jp-na">{jp.line || 'Jackpot: n/a'}</span>
              ) : (
                <span className="jp-na">Est. jackpot …</span>
              )}
            </div>
            {g.latest ? (
              <div className="nextdraw-latest">
                <span className="latest-label">Latest</span>
                <span className="latest-date">{formatResultDate(g.latest.date)}</span>
                <span className="latest-balls" aria-label={`${g.name} winning numbers`}>
                  {g.whites.map((n, i) => (
                    <span key={`${i}-${n}`} className="ball">
                      {pad2(n)}
                    </span>
                  ))}
                  {g.latest.ball != null && (
                    <span className="ball bonus" title="Mega Ball">
                      {pad2(g.latest.ball)}
                    </span>
                  )}
                </span>
              </div>
            ) : null}
          </button>
        );
      })}
    </section>
  );
}
