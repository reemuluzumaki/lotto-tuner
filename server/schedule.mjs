// Draw schedules, used to decide when the cached CSV is stale.
//   Lotto Texas:   Mon, Wed, Sat at 10:12 PM Central (America/Chicago)
//   Mega Millions: Tue, Fri at 10:00 PM Central (America/Chicago) = 11:00 PM ET
// Canonical copy of these clocks lives in src/drawSchedule.ts (used by the UI and npm run summary).
export const SCHEDULES = {
  lottotexas: { tz: 'America/Chicago', days: [1, 3, 6], hour: 22, minute: 12 },
  megamillions: { tz: 'America/Chicago', days: [2, 5], hour: 22, minute: 0 },
};

const AFTER_DRAW_MIN = 15; // don't look for results until this long after the draw
const REFETCH_MIN = 30; // while stale, re-download at most every 30 minutes

function partsIn(tz, date) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' });
  const o = Object.fromEntries(f.formatToParts(date).map((p) => [p.type, p.value]));
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour, min: +o.minute, s: +o.second, wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(o.weekday) };
}

/** UTC instant of a wall-clock time in a time zone. */
function zoned(tz, y, m, d, h, min) {
  let guess = Date.UTC(y, m - 1, d, h, min);
  for (let i = 0; i < 2; i++) {
    const p = partsIn(tz, new Date(guess));
    const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s);
    guess += Date.UTC(y, m - 1, d, h, min) - asUtc;
  }
  return new Date(guess);
}

const pad = (n) => String(n).padStart(2, '0');

/** Latest and next scheduled draws relative to `now`. */
export function drawTimes(game, now = new Date()) {
  const s = SCHEDULES[game];
  let last = null, next = null;
  for (let back = -8; back <= 8; back++) {
    const p = partsIn(s.tz, new Date(now.getTime() + back * 86400000));
    if (!s.days.includes(p.wd)) continue;
    const at = zoned(s.tz, p.y, p.m, p.d, s.hour, s.minute);
    const date = `${p.y}-${pad(p.m)}-${pad(p.d)}`;
    if (at <= now && (!last || at > last.at)) last = { date, at };
    if (at > now && (!next || at < next.at)) next = { date, at };
  }
  return { last, next };
}

/** Should the cached data be re-downloaded? */
export function staleness(game, cache, now = new Date()) {
  const { last, next } = drawTimes(game, now);
  const out = { lastScheduled: last?.date ?? null, lastScheduledAt: last?.at.toISOString() ?? null, nextScheduledAt: next?.at.toISOString() ?? null, stale: false, shouldFetch: false };
  if (!cache) return { ...out, stale: true, shouldFetch: true };
  out.stale = !!last && cache.last < last.date && now - last.at > AFTER_DRAW_MIN * 60000;
  out.shouldFetch = out.stale && now - new Date(cache.fetchedAt) > REFETCH_MIN * 60000;
  return out;
}
