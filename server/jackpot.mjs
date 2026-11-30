// Official estimated jackpots (annuity + cash value). Never fabricates a number:
// if every source fails and there is no cache, the API returns Jackpot: n/a.
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from './data.mjs';
import { drawTimes } from './schedule.mjs';

const UA = 'Mozilla/5.0 (LottoTuner local app)';
const TTL_MS = 2 * 60 * 60 * 1000; // 2 hours (within the 1–3 hour window)
const AFTER_DRAW_MIN = 20; // give the official site a little time after a draw

const GAMES = new Set(['lottotexas', 'megamillions']);

export const JACKPOT_SOURCES = {
  lottotexas: [
    {
      name: 'Texas Lottery Commission – Lotto Texas',
      url: 'https://www.texaslottery.com/export/sites/lottery/Games/Lotto_Texas/',
      parse: parseTexasPage,
    },
  ],
  megamillions: [
    {
      name: 'Texas Lottery Commission – Mega Millions',
      url: 'https://www.texaslottery.com/export/sites/lottery/Games/Mega_Millions/',
      parse: parseTexasPage,
    },
    {
      name: 'Mega Millions – official jackpot (GetLatestDrawData)',
      url: 'https://www.megamillions.com/cmspages/utilservice.asmx/GetLatestDrawData',
      parse: parseMegaMillionsApi,
      post: true,
    },
  ],
};

const cacheFile = (game) => path.join(DATA_DIR, `jackpot-${game}.json`);

async function readCache(game) {
  try {
    return JSON.parse(await fs.readFile(cacheFile(game), 'utf8'));
  } catch {
    return null;
  }
}

function stripComments(html) {
  return String(html).replace(/<!--[\s\S]*?-->/g, ' ');
}

function visibleText(html) {
  return stripComments(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();
}

const MONEY_RE = '\\$\\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\\.[0-9]+)?|[0-9]+(?:\\.[0-9]+)?)\\s*(Million|Billion)';

function normalizeMoney(raw) {
  const m = new RegExp(MONEY_RE, 'i').exec(raw.replace(/\s+/g, ' ').trim());
  if (!m) return null;
  const amount = Number(m[1].replace(/,/g, ''));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unit = m[2][0].toUpperCase() + m[2].slice(1).toLowerCase();
  const value = amount * (unit === 'Billion' ? 1e9 : 1e6);
  return { label: `$${m[1]} ${unit}`, value };
}

/** Format a numeric prize the way the official sites typically advertise it. */
export function formatPrizeLabel(n) {
  if (!Number.isFinite(n) || n <= 0) return null;
  const as = (scale) => {
    const x = n / scale;
    if (Math.abs(x - Math.round(x)) < 1e-9) return String(Math.round(x));
    const t = Math.round(x * 100) / 100;
    return String(t);
  };
  if (n >= 1e9) return `$${as(1e9)} Billion`;
  return `$${as(1e6)} Million`;
}

function isoDateFromUs(mdy) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(mdy);
  if (!m) return null;
  return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

function isoDateFromStamp(s) {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(s ?? ''));
  return m ? m[1] : null;
}

/**
 * Parse a Texas Lottery game page. Prefer the featured "Current Est. Annuitized
 * Jackpot" block (or the later "… is:" gameInfo block) so we do not pick up
 * another game's jackpot from the page chrome.
 */
export function parseTexasPage(html) {
  const text = visibleText(html);
  const patterns = [
    new RegExp(
      `Current\\s+Est\\.\\s+Annuitized\\s+Jackpot\\s+for\\s+(\\d{1,2}/\\d{1,2}/\\d{4})\\s*:?\\s*(${MONEY_RE})\\s*Est\\.\\s+Cash\\s+Value:?\\s*(${MONEY_RE})`,
      'i',
    ),
    new RegExp(
      `Est\\.\\s+Annuitized\\s+Jackpot\\s+for\\s+(\\d{1,2}/\\d{1,2}/\\d{4})\\s+is:\\s*(${MONEY_RE})\\s*Est\\.\\s+Cash\\s+Value:?\\s*(${MONEY_RE})`,
      'i',
    ),
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (!m) continue;
    // Groups: 1=date, 2=annuity text (3+4 inner), 5=cash text (6+7 inner).
    const annuity = normalizeMoney(m[2]);
    const cash = normalizeMoney(m[5]);
    if (!annuity) continue;
    return {
      annuity: annuity.value,
      annuityLabel: annuity.label,
      cash: cash?.value ?? null,
      cashLabel: cash?.label ?? null,
      forDate: isoDateFromUs(m[1]),
    };
  }
  return null;
}

export function parseMegaMillionsApi(body) {
  let data = typeof body === 'string' ? JSON.parse(body) : body;
  if (data && typeof data.d === 'string') data = JSON.parse(data.d);
  const jp = data?.Jackpot;
  if (!jp) return null;
  // Official site shows "Pending" when the next estimate is not verified / not posted.
  const next = Number(jp.NextPrizePool);
  const cash = Number(jp.NextCashValue);
  if (!Number.isFinite(next) || next <= 0) return null;
  return {
    annuity: next,
    annuityLabel: formatPrizeLabel(next),
    cash: Number.isFinite(cash) && cash > 0 ? cash : null,
    cashLabel: Number.isFinite(cash) && cash > 0 ? formatPrizeLabel(cash) : null,
    forDate: isoDateFromStamp(data.NextDrawingDate) ?? null,
  };
}

export function jackpotLine(info) {
  if (!info?.annuityLabel) return 'Jackpot: n/a';
  return info.cashLabel ? `Jackpot: ${info.annuityLabel} (${info.cashLabel} cash)` : `Jackpot: ${info.annuityLabel}`;
}

function decorate(game, parsed, { source, sourceUrl, fetchedAt, fromCache, warning } = {}) {
  const base = {
    game,
    annuity: parsed?.annuity ?? null,
    annuityLabel: parsed?.annuityLabel ?? null,
    cash: parsed?.cash ?? null,
    cashLabel: parsed?.cashLabel ?? null,
    forDate: parsed?.forDate ?? null,
    source: source ?? null,
    sourceUrl: sourceUrl ?? null,
    fetchedAt: fetchedAt ?? null,
    fromCache: !!fromCache,
    warning: warning || undefined,
  };
  return { ...base, line: jackpotLine(base), asOf: base.fetchedAt };
}

function unavailable(game, extra = {}) {
  return decorate(game, null, extra);
}

export function shouldRefreshJackpot(game, cache, now = new Date()) {
  if (!cache?.fetchedAt || cache.annuity == null) return true;
  const fetched = new Date(cache.fetchedAt);
  if (Number.isNaN(fetched.getTime())) return true;
  if (now - fetched >= TTL_MS) return true;
  const { last } = drawTimes(game, now);
  if (last && last.at > fetched && now - last.at > AFTER_DRAW_MIN * 60_000) return true;
  return false;
}

async function fetchJackpot(game) {
  const sources = JACKPOT_SOURCES[game];
  if (!sources) throw new Error(`Unknown game ${game}`);
  const errors = [];
  for (const src of sources) {
    try {
      const res = await fetch(src.url, {
        method: src.post ? 'POST' : 'GET',
        headers: src.post
          ? { 'User-Agent': UA, 'Content-Type': 'application/json; charset=utf-8', Accept: 'application/json' }
          : { 'User-Agent': UA, Accept: 'text/html' },
        body: src.post ? '{}' : undefined,
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const raw = await res.text();
      const parsed = src.parse(raw);
      if (!parsed?.annuityLabel) throw new Error('could not find an estimated jackpot on the page');
      const payload = decorate(game, parsed, {
        source: src.name,
        sourceUrl: src.url,
        fetchedAt: new Date().toISOString(),
        fromCache: false,
      });
      await fs.mkdir(DATA_DIR, { recursive: true });
      await fs.writeFile(cacheFile(game), JSON.stringify(payload, null, 2));
      return payload;
    } catch (e) {
      errors.push(`${src.name}: ${e.message}`);
    }
  }
  throw new Error(errors.join(' | '));
}

/** Return a jackpot payload. Uses cache when fresh; refreshes after TTL or after a draw. */
export async function getJackpot(game, { refresh = false } = {}) {
  if (!GAMES.has(game)) throw new Error(`unknown game ${game}`);
  const cached = await readCache(game);
  if (!refresh && cached?.annuityLabel && !shouldRefreshJackpot(game, cached)) {
    return decorate(game, cached, { ...cached, fromCache: true });
  }
  try {
    return await fetchJackpot(game);
  } catch (e) {
    if (cached?.annuityLabel) {
      return decorate(game, cached, {
        ...cached,
        fromCache: true,
        warning: `Refresh failed, showing cached estimate. ${e.message}`,
      });
    }
    return unavailable(game, { warning: e.message });
  }
}
