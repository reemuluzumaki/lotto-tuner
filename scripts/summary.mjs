#!/usr/bin/env node
// npm run summary [-- --json] [-- --no-save] [-- --no-refresh]
// Refreshes both games, computes current-era tuner states (tolerance ±1σ, draw order),
// diffs them against the previous snapshot in data/snapshot-<game>.json, prints a text + JSON summary,
// then saves the new snapshot. Works on Windows, macOS and Linux (no browser needed).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runnerImport } from 'vite';
import { fetchGame, getGame, DATA_DIR } from '../server/data.mjs';
import { getJackpot } from '../server/jackpot.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const JSON_ONLY = args.has('--json');
const SAVE = !args.has('--no-save');
const REFRESH = !args.has('--no-refresh');
const TOL = 1;

const load = async (rel) => (await runnerImport(pathToFileURL(path.join(ROOT, rel)).href, { root: ROOT, logLevel: 'silent' })).module;
const { GAMES, inEra } = await load('src/games.ts');
const { positionsFor, computeStats } = await load('src/stats.ts');
const { makeGameTopPicks, serializeGameTopPicks } = await load('src/makeTopPicks.ts');
const { summarizeNextDraw } = await load('src/drawSchedule.ts');

const fmtZ = (z) => `${z >= 0 ? '+' : '-'}${Math.abs(z).toFixed(2)}`;

async function summarize(gameId) {
  const def = GAMES[gameId];
  let data, warning;
  try {
    data = REFRESH ? await fetchGame(gameId) : await getGame(gameId);
  } catch (e) {
    data = await getGame(gameId).catch(() => null); // cached copy if any
    warning = `refresh failed: ${e.message}${data ? ' (using cached data)' : ''}`;
    if (!data) return { game: gameId, name: def.name, error: warning };
  }
  const era = def.eras[0];
  const draws = data.draws.filter((d) => inEra(d, era));
  const order = data.drawOrder ? 'draw' : 'sorted';
  const newest = draws.at(-1);
  const balls = positionsFor(era, order).map((pos) => {
    const st = computeStats(pos, draws, TOL);
    const byZ = [...st.numbers].sort((a, b) => b.z - a.z);
    return {
      key: pos.key,
      label: pos.label,
      counts: st.counts,
      states: Object.fromEntries(st.numbers.map((x) => [x.n, { state: x.state, count: x.count, z: +x.z.toFixed(3) }])),
      topSharp: byZ.slice(0, 3).map((x) => ({ n: x.n, count: x.count, z: +x.z.toFixed(2), state: x.state })),
      topFlat: byZ.slice(-3).reverse().map((x) => ({ n: x.n, count: x.count, z: +x.z.toFixed(2), state: x.state })),
    };
  });
  const snapFile = path.join(DATA_DIR, `snapshot-${gameId}.json`);
  let prev = null;
  try { prev = JSON.parse(await fs.readFile(snapFile, 'utf8')); } catch {}
  const comparable = prev && prev.era === era.id && prev.order === order && prev.tolerance === TOL;
  const changes = balls.map((b) => {
    const pb = comparable ? prev.balls.find((x) => x.key === b.key) : null;
    const list = [];
    if (pb) for (const [n, cur] of Object.entries(b.states)) {
      const old = pb.states[n];
      if (old && old.state !== cur.state) list.push({ n: +n, from: old.state, to: cur.state, z: cur.z });
    }
    return { key: b.key, label: b.label, changes: list };
  });
  const top = makeGameTopPicks({ game: gameId, name: def.name, era, draws, order, tolerance: TOL });
  const snapshot = { game: gameId, savedAt: new Date().toISOString(), era: era.id, order, tolerance: TOL, draws: draws.length, last: newest?.date, balls };
  if (SAVE) {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(snapFile, JSON.stringify(snapshot));
  }
  return {
    game: gameId,
    name: def.name,
    source: data.source,
    fetchedAt: data.fetchedAt,
    warning,
    era: era.label,
    order,
    tolerance: TOL,
    drawsInEra: draws.length,
    newest: newest && { date: newest.date, numbers: newest.numbers.slice(0, era.whiteCount), bonus: era.bonus ? (era.bonus.from === 'ball' ? newest.ball : newest.numbers[era.whiteCount]) : undefined },
    previousSnapshot: prev ? { savedAt: prev.savedAt, last: prev.last, comparable: !!comparable } : null,
    newDrawsSincePrevious: prev ? draws.filter((d) => d.date > prev.last).map((d) => d.date) : [],
    stateChanges: changes.filter((c) => c.changes.length),
    balls: balls.map(({ states, ...rest }) => rest),
    topPicks: top ? serializeGameTopPicks(top) : null,
    nextDraw: summarizeNextDraw(gameId, newest?.date ?? data.last ?? null),
    jackpot: await getJackpot(gameId, { refresh: REFRESH }),
  };
}

const results = [];
for (const g of Object.keys(GAMES)) results.push(await summarize(g));
const summary = { generatedAt: new Date().toISOString(), settings: { tolerance: TOL, order: 'draw (sorted if the source has no draw order)', era: 'current matrix' }, games: results };
await fs.mkdir(DATA_DIR, { recursive: true });
await fs.writeFile(path.join(DATA_DIR, 'summary-latest.json'), JSON.stringify(summary, null, 2));

if (JSON_ONLY) {
  console.log(JSON.stringify(summary, null, 2));
} else {
  const L = [];
  L.push(`LOTTO TUNER SUMMARY · ${new Date().toLocaleString()} · tolerance ±${TOL}σ · current era`);
  for (const r of results) {
    L.push('');
    if (r.error) { L.push(`== ${r.name}: ERROR ${r.error}`); continue; }
    const b = r.newest.bonus !== undefined ? `  +${r.newest.bonus}` : '';
    L.push(`== ${r.name} · newest draw ${r.newest.date}: ${r.newest.numbers.join(' ')}${b}  (${r.drawsInEra} draws in ${r.era.split(' · ')[0]}, ${r.order} order)`);
    if (r.nextDraw?.line) L.push(`   Next draw: ${r.nextDraw.line} — ${r.nextDraw.countdown}${r.nextDraw.resultsPending ? '  (results pending)' : ''}`);
    if (r.jackpot) {
      const asOf = r.jackpot.warning && r.jackpot.asOf ? `  (as of ${new Date(r.jackpot.asOf).toLocaleString()})` : '';
      const src = r.jackpot.source ? `  [${r.jackpot.source}]` : '';
      L.push(`   ${r.jackpot.line}${asOf}${src}`);
    }
    if (r.warning) L.push(`   ! ${r.warning}`);
    if (!r.previousSnapshot) L.push('   (no previous snapshot – baseline saved)');
    else {
      L.push(`   vs snapshot of ${new Date(r.previousSnapshot.savedAt).toLocaleString()} (last draw then ${r.previousSnapshot.last}); new draws: ${r.newDrawsSincePrevious.join(', ') || 'none'}`);
      if (!r.previousSnapshot.comparable) L.push('   (previous snapshot used other settings – no diff)');
      else if (!r.stateChanges.length) L.push('   State changes: none');
      else for (const c of r.stateChanges) L.push(`   ${c.label}: ` + c.changes.map((x) => `${x.n} ${x.from}→${x.to} (${fmtZ(x.z)}σ)`).join(', '));
    }
    if (r.topPicks) {
      const head = `current era, ±${r.tolerance}σ, ${r.order} order, whole era, as of ${r.topPicks.asOf}`;
      L.push(`   Frequency picks (${head}):`);
      for (const p of r.topPicks.picks) L.push(`     ${p.label.padEnd(18)} ${p.line}`);
      if (r.topPicks.gann?.length) {
        const c = r.topPicks.gannCandidates;
        const bonus = c?.bonus ? `, ${c.bonus} on the Mega/Bonus 1–${c.bonusMax} crosses` : '';
        L.push(`   Gann Square of 9 picks (Number-layout crosses: ${c?.whites ?? '?'} of 1–${c?.whiteMax ?? '?'}${bonus}; ${head}):`);
        for (const p of r.topPicks.gann) L.push(`     ${p.label.padEnd(18)} ${p.line}`);
      }
    }
    for (const ball of r.balls) {
      L.push(`   ${ball.label.padEnd(26)} ♯ ${ball.topSharp.map((x) => `${x.n}(${fmtZ(x.z)})`).join(' ').padEnd(30)} ♭ ${ball.topFlat.map((x) => `${x.n}(${fmtZ(x.z)})`).join(' ')}`);
    }
  }
  L.push('');
  L.push('Hot/cold describes past draws only; it does not change the odds.');
  console.log(L.join('\n'));
  console.log('\nJSON:');
  console.log(JSON.stringify(summary));
}
