// Fetches, parses and caches official draw history. Never fabricates data:
// if every source fails and there is no cache, the API returns an error.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { staleness } from './schedule.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = path.join(ROOT, 'data');
const UA = 'Mozilla/5.0 (LottoTuner local app)';

export const SOURCES = {
  lottotexas: [
    {
      name: 'Texas Lottery Commission – Lotto Texas CSV',
      url: 'https://www.texaslottery.com/export/sites/lottery/Games/Lotto_Texas/Winning_Numbers/lottotexas.csv',
      parse: parseTexasCsv(6, false),
      drawOrder: true,
    },
  ],
  megamillions: [
    {
      name: 'Texas Lottery Commission – Mega Millions CSV',
      url: 'https://www.texaslottery.com/export/sites/lottery/Games/Mega_Millions/Winning_Numbers/megamillions.csv',
      parse: parseTexasCsv(5, true),
      drawOrder: true,
    },
    {
      name: 'New York State Gaming Commission – data.ny.gov (fallback)',
      url: 'https://data.ny.gov/api/views/5xaw-6ayf/rows.csv?accessType=DOWNLOAD',
      parse: parseNyCsv,
      drawOrder: false, // NY publishes the white balls sorted ascending
    },
  ],
};

const pad = (n) => String(n).padStart(2, '0');

// Texas CSV rows: Game,Month,Day,Year,n1..nK[,ball][,multiplier]
function parseTexasCsv(k, hasBall) {
  return (text) => {
    const draws = [];
    for (const line of text.split(/\r?\n/)) {
      const c = line.split(',').map((s) => s.trim());
      if (c.length < 4 + k || !/^\d+$/.test(c[1] ?? '')) continue;
      const [m, d, y] = [c[1], c[2], c[3]].map(Number);
      const numbers = c.slice(4, 4 + k).map(Number);
      if (numbers.some((x) => !Number.isFinite(x) || x <= 0)) continue;
      const draw = { date: `${y}-${pad(m)}-${pad(d)}`, numbers };
      if (hasBall) {
        const b = Number(c[4 + k]);
        if (!Number.isFinite(b) || b <= 0) continue;
        draw.ball = b;
        const mult = Number(c[5 + k]);
        if (c[5 + k] && Number.isFinite(mult)) draw.multiplier = mult;
      }
      draws.push(draw);
    }
    return draws;
  };
}

// NY CSV: Draw Date,Winning Numbers,Mega Ball,Multiplier
function parseNyCsv(text) {
  const draws = [];
  for (const line of text.split(/\r?\n/).slice(1)) {
    const c = line.split(',');
    const md = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(c[0] ?? '');
    if (!md) continue;
    const numbers = (c[1] ?? '').trim().split(/\s+/).map(Number);
    const ball = Number(c[2]);
    if (numbers.length !== 5 || !ball) continue;
    const draw = { date: `${md[3]}-${md[1]}-${md[2]}`, numbers, ball };
    if (c[3] && Number(c[3])) draw.multiplier = Number(c[3]);
    draws.push(draw);
  }
  return draws;
}

const cacheFile = (game) => path.join(DATA_DIR, `${game}.json`);

async function readCache(game) {
  try {
    return JSON.parse(await fs.readFile(cacheFile(game), 'utf8'));
  } catch {
    return null;
  }
}

export async function fetchGame(game) {
  const sources = SOURCES[game];
  if (!sources) throw new Error(`Unknown game ${game}`);
  const errors = [];
  for (const src of sources) {
    try {
      const res = await fetch(src.url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const draws = src.parse(await res.text());
      if (draws.length < 50) throw new Error(`only ${draws.length} draws parsed`);
      draws.sort((a, b) => a.date.localeCompare(b.date));
      // de-duplicate by date (keep last)
      const byDate = new Map(draws.map((d) => [d.date, d]));
      const clean = [...byDate.values()];
      const payload = {
        game,
        source: src.name,
        sourceUrl: src.url,
        drawOrder: src.drawOrder,
        fetchedAt: new Date().toISOString(),
        count: clean.length,
        first: clean[0].date,
        last: clean[clean.length - 1].date,
        draws: clean,
      };
      await fs.mkdir(DATA_DIR, { recursive: true });
      await fs.writeFile(cacheFile(game), JSON.stringify(payload));
      return payload;
    } catch (e) {
      errors.push(`${src.name}: ${e.message}`);
    }
  }
  throw new Error(`All sources failed – ${errors.join(' | ')}`);
}

export async function getGame(game, { refresh = false, auto = false } = {}) {
  if (!refresh) {
    const cached = await readCache(game);
    const sched = staleness(game, cached);
    if (cached && !(auto && sched.shouldFetch)) return { ...cached, fromCache: true, schedule: sched };
  }
  try {
    const fresh = await fetchGame(game);
    return { ...fresh, fromCache: false, schedule: staleness(game, fresh) };
  } catch (e) {
    const cached = await readCache(game);
    if (cached) return { ...cached, fromCache: true, schedule: staleness(game, cached), warning: `Refresh failed, showing cached data. ${e.message}` };
    throw e;
  }
}
