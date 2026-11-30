// Official draw schedules, in America/Chicago (Texas Lottery time).
//
// Lotto Texas — Mon, Wed, Sat at 10:12 PM CT:
//   Texas Lottery: "Lotto Texas drawings are held every Monday, Wednesday and
//   Saturday evening at 10:12 p.m. CT"
//   https://www.texaslottery.com/export/sites/lottery/Games/Lotto_Texas/
//
// Mega Millions — Tue, Fri at 10:00 PM CT (11:00 PM ET), unchanged as the
// official draw clock in the April 2025 refresh:
//   Mega Millions FAQ: "drawings are held Tuesdays and Fridays at 11 p.m.
//   Eastern Time, 10 p.m. Central Time"
//   https://www.megamillions.com/faqs/
//   The Texas Lottery *broadcasts* the drawing at 10:12 p.m. CT; the official
//   draw time used here is the Mega Millions 10:00 p.m. CT clock.
import type { GameId } from './games';

export const TZ_CT = 'America/Chicago';
export const TZ_ET = 'America/New_York';

export interface GameSchedule {
  days: number[]; // 0 = Sunday … 6 = Saturday
  hour: number; // 24-hour clock in America/Chicago
  minute: number;
  dayNames: string;
  timeLabelCT: string;
}

export const DRAW_SCHEDULES: Record<GameId, GameSchedule> = {
  lottotexas: {
    days: [1, 3, 6],
    hour: 22,
    minute: 12,
    dayNames: 'Mon, Wed, Sat',
    timeLabelCT: '10:12 PM CT',
  },
  megamillions: {
    days: [2, 5],
    hour: 22,
    minute: 0,
    dayNames: 'Tue, Fri',
    timeLabelCT: '10:00 PM CT',
  },
};

export interface ScheduledDraw {
  /** Calendar date of the draw in America/Chicago (YYYY-MM-DD). */
  date: string;
  /** Instant the drawing is scheduled to start. */
  at: Date;
}

export interface NextDrawInfo {
  game: GameId;
  last: ScheduledDraw | null;
  next: ScheduledDraw | null;
  /** True when the latest cached result is older than the most recent scheduled draw. */
  resultsPending: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');

function partsIn(tz: string, date: Date) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
  });
  const o = Object.fromEntries(f.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    y: +o.year,
    m: +o.month,
    d: +o.day,
    h: +o.hour,
    min: +o.minute,
    s: +o.second,
    wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(o.weekday),
  };
}

/** UTC instant of a wall-clock time in a time zone (handles DST). */
export function zonedTime(tz: string, y: number, m: number, d: number, h: number, min: number): Date {
  let guess = Date.UTC(y, m - 1, d, h, min);
  for (let i = 0; i < 2; i++) {
    const p = partsIn(tz, new Date(guess));
    const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s);
    guess += Date.UTC(y, m - 1, d, h, min) - asUtc;
  }
  return new Date(guess);
}

/** Latest past and next upcoming scheduled draws relative to `now`. If today's draw time has passed, `next` is the following draw. */
export function scheduledDraws(game: GameId, now = new Date()): { last: ScheduledDraw | null; next: ScheduledDraw | null } {
  const s = DRAW_SCHEDULES[game];
  let last: ScheduledDraw | null = null;
  let next: ScheduledDraw | null = null;
  for (let back = -10; back <= 10; back++) {
    const p = partsIn(TZ_CT, new Date(now.getTime() + back * 86400000));
    if (!s.days.includes(p.wd)) continue;
    const at = zonedTime(TZ_CT, p.y, p.m, p.d, s.hour, s.minute);
    const date = `${p.y}-${pad(p.m)}-${pad(p.d)}`;
    if (at.getTime() <= now.getTime() && (!last || at > last.at)) last = { date, at };
    if (at.getTime() > now.getTime() && (!next || at < next.at)) next = { date, at };
  }
  return { last, next };
}

export function nextDrawInfo(game: GameId, latestCachedDate: string | null | undefined, now = new Date()): NextDrawInfo {
  const { last, next } = scheduledDraws(game, now);
  const resultsPending = !!last && !!latestCachedDate && latestCachedDate < last.date;
  return { game, last, next, resultsPending };
}

export function formatCountdown(ms: number): string {
  if (ms <= 0) return 'now';
  const total = Math.floor(ms / 1000);
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (d > 0) return `in ${d}d ${h}h`;
  if (h > 0) return `in ${h}h ${m}m`;
  return `in ${m}m`;
}

function timeParts(at: Date, tz: string) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  const o = Object.fromEntries(f.formatToParts(at).map((p) => [p.type, p.value]));
  return { weekday: o.weekday, month: o.month, day: o.day, year: o.year, time: `${o.hour}:${o.minute} ${o.dayPeriod}` };
}

export function formatDrawWhen(at: Date): { weekday: string; date: string; ct: string; et: string; line: string } {
  const c = timeParts(at, TZ_CT);
  const e = timeParts(at, TZ_ET);
  const date = `${c.month} ${c.day}, ${c.year}`;
  return {
    weekday: c.weekday,
    date,
    ct: `${c.time} CT`,
    et: `${e.time} ET`,
    line: `${c.weekday}, ${date} at ${c.time} CT (${e.time} ET)`,
  };
}

/** Plain-text + JSON-friendly payload for the summary script and copy/export. */
export function summarizeNextDraw(game: GameId, latestCachedDate: string | null | undefined, now = new Date()) {
  const info = nextDrawInfo(game, latestCachedDate, now);
  if (!info.next) return { game, next: null, resultsPending: info.resultsPending, lastScheduled: info.last?.date ?? null };
  const when = formatDrawWhen(info.next.at);
  const countdown = formatCountdown(info.next.at.getTime() - now.getTime());
  return {
    game,
    date: info.next.date,
    weekday: when.weekday,
    atCT: when.ct,
    atET: when.et,
    atISO: info.next.at.toISOString(),
    line: when.line,
    countdown,
    resultsPending: info.resultsPending,
    lastScheduled: info.last?.date ?? null,
  };
}
