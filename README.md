# 🎸 Lotto Tuner

A local web app that downloads the official past winning numbers for **Lotto Texas** and **Mega Millions**
and "tunes" every number on every ball like a chromatic guitar tuner: each number is **♭ Flat** (drawn less
often than a fair draw would give), **● Tuned** (within tolerance) or **♯ Sharp** (drawn more often), and the
numbers of each ball are sorted by frequency.

## Run it on Windows

**One-click (recommended):** unzip, then double-click **`install-desktop-shortcut.bat`** once. It puts
**Lotto Tuner** and **Stop Lotto Tuner** icons on your Desktop. Add Start-menu entries too with
`powershell -NoProfile -ExecutionPolicy Bypass -File .\create-desktop-shortcut.ps1 -StartMenu`.

- **Lotto Tuner** (`launch-lotto-tuner.vbs`) starts the production server in the background with no console window,
  waits for port 5173, then opens your browser. If the server is already running it only opens the browser.
  It looks for `node.exe` in `%LOCALAPPDATA%\Programs\nodejs` first (plus versioned sub-folders), then Program Files,
  then the user/machine PATH read straight from the registry, so it works even if this session's PATH hasn't refreshed.
  On first run it runs `npm install` and builds `dist\`. Logs go to `data\install.log`, `data\build.log` and `data\server.log`.
- **Stop Lotto Tuner** (`stop-lotto-tuner.vbs`) asks the server to exit, or kills the PID in `data\server.pid` if that fails.
- After updating the source, delete `dist\` (or run `npm run build`) so the launcher picks up the new build.

**Manual:**

1. Install **Node.js 20.19 or newer** (22 LTS or 24 LTS recommended) from <https://nodejs.org>.
2. Unzip `lotto-tuner.zip` somewhere, e.g. `C:\Users\<you>\lotto-tuner`.
3. Either double-click **`start-lotto-tuner.bat`**, or open PowerShell / Command Prompt in that folder and run:

   ```
   npm install
   npm run dev
   ```

4. Open <http://localhost:5173>. (The first launch downloads the draw files; after that they are cached.)

Other commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server with hot reload (Express API + Vite) on port 5173 |
| `npm start` | Builds an optimized bundle to `dist/` and serves it on port 5173 |
| `npm run serve` | Serves an existing `dist/` build without rebuilding |
| `npm run typecheck` | TypeScript type check |
| `npm run summary` | Command-line summary of both games (see below); add `-- --json` for JSON only, `-- --no-refresh` to use the cache, `-- --no-save` to leave the snapshot alone |

Use a different port with `set PORT=8080` (cmd) or `$env:PORT=8080` (PowerShell) before `npm run dev`.
Works the same on macOS/Linux.

## Stack

- **React 19 + TypeScript + Vite 8** for the UI.
- **Hand-built SVG** for the tuner gauges, LEDs, number meters and the spectrum chart, animated with CSS
  (the needle swings with an overshoot "spring" and a slight idle wobble like a real tuner).
- **Node + Express 5** backend (`server/`) that fetches the CSVs server-side (no browser CORS issues),
  parses them and caches them to `data/<game>.json`. In dev it hosts Vite as middleware, so one process/one port.
- No paid or closed components; everything is MIT/ISC licensed.

## Data

| Game | Primary source | Fallback |
| --- | --- | --- |
| Lotto Texas | Texas Lottery Commission CSV: `texaslottery.com/.../Lotto_Texas/Winning_Numbers/lottotexas.csv` | cached copy |
| Mega Millions | Texas Lottery Commission CSV: `texaslottery.com/.../Mega_Millions/Winning_Numbers/megamillions.csv` | NY State Gaming Commission open data `data.ny.gov/api/views/5xaw-6ayf/rows.csv`, then cached copy |

- The Texas files list the balls **in the order they were drawn**, which makes the "Draw order" mode
  possible. The NY fallback only lists white balls in ascending order, so the app switches to "Sorted" mode if it is used.
- **⟳ Refresh** downloads the files again. If the download fails, the app keeps showing the cached data and says so.
  Nothing is ever made up; with no source and no cache you get an error.
- The analysis is done inside one **matrix era** at a time, because mixing pools of different sizes would skew
  the frequencies. The newest (current) era is the default:

| Game | Era | Matrix |
| --- | --- | --- |
| Lotto Texas | Apr 26 2006 → present (**current**) | 6 of 54 |
| | May 7 2003 → Apr 22 2006 | 5 of 44 + Bonus Ball 1–44 (the Texas CSV puts the bonus in the 6th column) |
| | Jul 19 2000 → May 3 2003 | 6 of 54 |
| | Nov 14 1992 → Jul 15 2000 | 6 of 50 |
| Mega Millions | Apr 8 2025 → present (**current**) | 5 of 70 + Mega Ball 1–24 |
| | Oct 31 2017 → Apr 4 2025 | 5 of 70 + Mega Ball 1–25 |
| | Oct 22 2013 → Oct 27 2017 | 5 of 75 + Mega Ball 1–15 |
| | Jun 24 2005 → Oct 18 2013 | 5 of 56 + Mega Ball 1–46 |
| | May 2002 → Jun 21 2005 (Texas file starts Dec 5 2003) | 5 of 52 + Mega Ball 1–52 |

  These dates match the published game history and the number ranges seen in the files (the app warns
  if a draw in an era has a number outside that era's range).
- Inside an era you can use the whole era, the **last N draws**, or a **date range**.

## The tuning method

For every ball ("string") and every number on it ("note"):

1. **Frequency** = how many times the number came up on that ball in the selected draws (`n` draws).
2. **In-tune reference** = the count a fair draw is expected to give, `E = n · p`:
   - *Draw order* (Ball 1 = first ball out of the machine): every number is equally likely in every slot, `p = 1/N`.
   - *Sorted* (Ball 1 = lowest number on the ticket): the exact order-statistic probability that `j` is the
     k-th smallest of `m` numbers drawn from `N`: `p = C(j−1, k−1) · C(N−j, m−k) / C(N, m)`.
     This is why Ball 1 sorted expects lots of small numbers; it is not treated as flat.
   - *Mega Ball / Bonus Ball*: `p = 1/N` of its own pool.
   - *All white balls (pooled)*: chance the number is anywhere among the whites, `p = m/N`.
3. **Deviation** in standard deviations: `z = (count − E) / √(n·p·(1−p))` (binomial σ). Percent vs expected is also shown.
4. **Cents**: the needle face spans ±3σ = ±50 cents (`cents = z/3 · 50`, clipped at the ends).
5. **State**: `z < −tol` → ♭ Flat (cold), `|z| ≤ tol` → ● Tuned, `z > tol` → ♯ Sharp (hot).
   The tolerance slider goes from ±0.25σ to ±3σ; the default ±1σ leaves about 68% of numbers "tuned" when the draw is fair.
6. Each ball also gets a χ² goodness-of-fit "whole-string check" telling you if its overall spread is unusual.

### Using it
- Game switcher at the top; ⟳ Refresh re-downloads.
- The row of small tuners is one per ball; each one points at that ball's hottest number (or the number you picked). Click one to open it.
- Click any number chip or spectrum bar to swing the big needle to it. Keyboard: ← → step through the sorted list, ↑ ↓ change balls.

> Lottery draws are independent random events. Hot or cold numbers describe the past only and do not change
> the odds of any future draw. Always check winning numbers with the official lottery.

## Gann Square of 9 panel

A geometric / esoteric overlay under the spectrum chart, for whichever ball ("string") is selected. **It has no predictive
power over random draws**: where a number lands on the spiral says nothing about its odds (also stated in the app).

**Layout (one canonical orientation, used everywhere)**
- 1 is in the centre, 2 is directly to its right, and the spiral winds **clockwise** on screen (right, down, left, up, ...):
  ```
  7 8 9
  6 1 2
  5 4 3
  ```
  The odd squares 9, 25, 49, 81 line up on the upper-right diagonal (the 45° ordinal line).
- Grid = the smallest odd square that holds the pool: 5x5 for Mega Ball (24/25), 7x7 for the 44 bonus ball, 9x9 for 54 and 70.
- **Cardinal cross** (gold, ✚) = the centre row and column (0/90/180/270°). **Ordinal cross** (violet, ✕) = the two diagonals (45/135/225/315°).

**Two layouts (toggle)**
- **Rank layout (default)**: the frequency-sorted list wound along the spiral, rank 1 at the centre, the last rank on the outer edge.
  It follows the list's current sort (Hot → cold by default; Cold → hot puts the coldest in the centre; the plain 1 → N sort has no frequency rank, so it falls back to hot → cold).
  Each cell shows the number, its hit count and its flat / tuned / sharp colour; the tiny corner figure is the rank.
- **Number layout**: each lottery number sits at its own Gann position (number n = spiral position n).

**Formulas**
- Gann angle: `angle(n) = (180·√n − 225) mod 360`, measured from east (right), increasing clockwise as drawn
  (so 9, 25, 49 = 315°, the upper-right diagonal). +2 in √n = one full turn, so +0.5 = 90°, +1 = 180°.
  In Rank layout `n` is the rank position; in Number layout it is the number. The formula is continuous, so for the first
  rings it can differ from the real cell by up to about 45° and converges outward; "Cell on grid" (cardinal / ordinal / off-cross)
  is read from the actual drawn cell.
- Harmonic partners of `n` (kept inside the pool, rounded to whole positions, shown with their state):
  - same angle, other rings: `(√n ± 2k)²`
  - 90° / 180° / 270° turns: `(√n ± 0.5)²`, `(√n ± 1)²`, `(√n ± 1.5)²` (and the same offsets with more rings, `±2.5, ±3, ...`)
  - In Rank layout the squares are rank positions and each is shown as the number sitting at that rank.
- "Where the states fall" counts flat / tuned / sharp numbers on the cardinal cross, ordinal cross, off-cross and centre.
- Clicking a cell (or a partner chip) selects that number everywhere: the big tuner needle swings to it, and the tuner readout shows its Gann angle and cell.

## Next draw

A bar under the header shows the **next official draw** for both games: weekday, date, time in Central (Texas Lottery) and Eastern (for Reemul), and a countdown such as `in 1d 4h`. If that evening's draw time has already passed, it rolls to the following draw. If the cached results are older than the most recent scheduled draw, a **results pending** hint appears.

The same bar shows each game's **estimated jackpot** (annuitized amount, plus the cash value when the official page lists one). Amounts come from the Texas Lottery game pages, with megamillions.com as a fallback for Mega Millions. They are fetched server-side (`/api/jackpot/:game`), cached for about two hours, and refreshed after a draw. If a fetch fails, the last cached estimate is shown with an **as of** time. If no official estimate can be found, the bar shows `Jackpot: n/a` — it never invents a number.

Under the jackpot, each box also shows the **latest official draw**: the draw date and the winning numbers as ball chips (the Mega Ball is gold). These come from the cached (and auto-refreshed) draw history, so they update when a new result is published. If that evening's draw has already taken place but the new numbers are not in the cache yet, the most recent result stays visible and a **results pending** hint appears.

Schedules (in `src/drawSchedule.ts`, America/Chicago):

- Lotto Texas: Monday, Wednesday and Saturday at 10:12 PM CT (official Texas Lottery page).
- Mega Millions: Tuesday and Friday at 10:00 PM CT / 11:00 PM ET (official Mega Millions FAQ). The Texas Lottery broadcasts the drawing at 10:12 PM CT; the countdown uses the official 10:00 PM CT draw clock.

`npm run summary` prints the same next-draw line and jackpot (and `nextDraw` / `jackpot` in the JSON).


## Top Picks

A prominent section at the top of the app (and in `npm run summary`) shows ready-made tickets for **both**
games at once, regardless of which game is selected in the tuner. They always use the **current matrix era**, the
**whole era**, **±1σ** tolerance and **draw-order** states (or sorted, if the source has no draw order). They do
**not** follow the era / window / tolerance controls further down, so they stay the same until a new draw is published.

### Frequency picks

| Ticket | How it is built |
| --- | --- |
| **#1 Sharp** | On each ball, take the unused number with the highest frequency z; Mega/Bonus Ball is the hottest on its own tuner. Whites are then shown sorted. |
| **#2 Balanced mix** | From the pooled whites, take an even sharp / tuned / flat split (2+2+2 for Lotto Texas, 2+2+1 for Mega Millions): the sharpest, then the most in-tune (smallest absolute z), then the flattest. Mega/Bonus is the most in-tune on its own tuner. This mix is pure frequency — it does not use the Square of 9. |
| **#3 Overdue/flat** | On each ball, take the unused number with the largest gap z (most overdue vs a geometric gap); ties go to the flatter frequency z, then the lower number. Mega/Bonus is the most overdue on its own tuner. Whites are then shown sorted. |

### Gann Square of 9 picks

The candidate set is the numbers that sit on the Square of 9 **cardinal or ordinal cross in the Number layout**
(the number's own cell on the classic spiral; 1 at the centre is included as a cardinal/centre cell). This is the
true Gann geometry, not the rank layout. For 1–54 that is 26 numbers on the 9×9 grid; for 1–70, 30 numbers; for the
Mega Ball 1–24, 16 numbers on the 5×5 grid. Balls are marked ✚ (cardinal or centre) or ✕ (ordinal).

| Ticket | How it is built |
| --- | --- |
| **#4 Gann Sharp** | On each ball, take the unused *candidate* with the highest frequency z. |
| **#5 Gann Tuned** | On each ball, take the unused candidate with the smallest absolute z. |
| **#6 Gann Flat** | On each ball, take the unused candidate with the most negative z. |

Selection is per-ball in draw order, the same way as #1 Sharp (every number 1–N can appear on every ball). If a ball
has no unused candidate left, the next remaining *pooled* cross candidate is used and the rationale says so. Tie-breaks:
cardinal (and the centre) over ordinal, then a harmonic partner of the hottest pooled number, then the lower number.
Mega/Bonus Ball is chosen by the same rule from its own grid's crosses and its own tuner states. Whites are then shown sorted.

Tickets are deterministic (no random numbers), have no duplicate numbers, and are valid for the current matrix
(Lotto Texas: 6 of 1–54, sorted; Mega Millions: 5 of 1–70 plus a Mega Ball 1–24). Each ticket has a one-line rationale,
state-coloured balls, a copy button, and the data-as-of draw date. The backtest of frequency and Gann sharp / tuned / flat
strategies was no better than random; the section says so. `npm run summary` prints both groups (JSON: `topPicks.picks` and `topPicks.gann`).


## Analysis tabs

Everything below follows the era, window (whole era / last N / dates), tolerance and draw-order/sorted controls,
and the selected ball and number.

### Pick builder
- Strategies: **all sharp**, **all tuned**, **all flat**, **custom mix** (e.g. 2 sharp + 2 tuned + 1 flat; anything left over is "any"), **random**.
- White balls from **Per ball**: ball *i* of the ticket comes from ball *i*'s own tuner states (in draw order, or sorted
  position when Sorted is on). In per-ball mode a mix's states are shuffled across the balls on each ticket.
  **Pooled whites** uses the all-white-balls states. Mega Ball / Bonus Ball has its own rule (sharp / tuned / flat / any).
- Optional **Gann filters** (Number layout of the white pool): on the cardinal cross, on the ordinal cross, on either cross,
  or harmonic partners of a number you choose.
- No duplicate numbers within a ticket, and no duplicate tickets. If a slot has no number left in the requested state,
  the rule is relaxed for that slot (state first, then the Gann filter) and the app tells you how many slots that happened to.
- **Seedable**: the same seed, settings and data always give the same tickets. ⟳ Re-roll steps the seed.
- **Copy to clipboard** (plain text) and **Export CSV** (numbers plus each number's state).

### Backtest (walk-forward)
- For each draw in the analysis window, the tuner states are recomputed from **only the draws before it** inside
  the selected era. The lookback is 50 / 100 / 250 / 500 / all prior draws, and counts slide incrementally, so the whole
  6/54 era takes about 70 ms in the browser.
  The Pick builder's scope, mix, Gann filter and bonus rule generate *k* tickets per draw (default 5) with the chosen strategy
  (sharp / flat / tuned / mix / random). Each ticket is scored by how many white balls match (any order), plus Mega/Bonus hits.
- Alongside every strategy, an equal number of purely random tickets is scored.
- The exact **hypergeometric** reference is P(k) = C(m,k)·C(N−m, m−k)/C(N,m), with mean m²/N
  (0.667 for 6/54, 0.357 for 5/70).
- **Significance**: a one-sample z-test of the per-draw average matches against the theoretical mean, two-sided p.
  The verdict says plainly "No better than random" when p ≥ 0.05. If something comes out "significant", the verdict warns
  about multiple testing.
- Charts: the match-count distribution (strategy vs random vs exact), and the cumulative excess matches vs chance with a ≈±2σ envelope.
  "Compare all strategies" runs every strategy with the same settings.
- **Gann Sharp / Tuned / Flat** presets issue one deterministic ticket per draw, using the same Number-layout cross method as the Top Picks panel (not a random draw from on-cross numbers).

### Trend
Rolling-window z-score (default 100 draws, adjustable) for the selected number on the selected ball. The green band is
±tolerance; the blue and orange zones are flat and sharp. Dots mark state changes (hover for the date), and the last 8 changes are listed.
You can overlay the top 3 sharp, the top 3 flat, or up to 3 numbers you type.

### Gaps / overdue
For each number on the selected ball: hits, **current gap** (draws since the last hit), geometric expected gap (1−p)/p,
average and maximum gap, **gap z** = (current − (1−p)/p)/(√(1−p)/p), and P(gap ≥ current) = (1−p)^current.
The table is sortable; click a row to select the number. The selected number's gap z is also the **amber inner "GAP" needle**
on the big tuner ("recent" ← → "overdue"). Being overdue does not make a number more likely.

### Pairs
An N×N canvas heat map of how often two white balls came out in the same draw, coloured by deviation from the
expected pair count n·m(m−1)/(N(N−1)): blue means fewer than expected, red means more, saturating at ±3σ. Hover a cell for
its counts; click to focus a number. The side panel lists its top and rarest companions and the most frequent pairs.
With few draws (e.g. the current Mega Millions era, about 0.7 expected per pair) the map is mostly noise, and the app says so.

## Auto-refresh and alerts

- **In the app**: on load and every 10 minutes while the page is open, the app asks the server to check the draw schedule.
  The server re-downloads only when the cache is older than the latest scheduled draw: Lotto Texas Mon/Wed/Sat 10:12 PM
  Central, Mega Millions Tue/Fri 11:00 PM Eastern, from 15 minutes after the draw, at most every 30 minutes until the new result appears.
  A toast announces a new draw.
- **Command line**: `npm run summary` (plain Node, no browser; works on Windows, macOS and Linux) does the following:
  1. Re-downloads both games. If a download fails, it uses the cache and warns.
  2. Computes current-era states with ±1σ tolerance in draw order.
  3. Compares them with the previous snapshot in `data/snapshot-<game>.json` and prints the newest draw, new draws since
     the snapshot, every number that changed state per ball (e.g. `38 tuned→sharp`), and the top 3 sharp / flat per ball.
  4. Prints the same as JSON, writes `data/summary-latest.json`, and saves the new snapshot.

  Example:
  ```
  == Mega Millions · newest draw 2026-11-24: 44 42 38 45 62  +16  (171 draws in 5/70 + Mega 1/24, draw order)
     vs snapshot of 11/26/2026, 9:30:32 PM (last draw then 2026-11-20); new draws: 2026-11-24
     All white balls (pooled): 38 tuned→sharp (+1.12σ), 45 flat→tuned (-0.95σ)
     Ball 1                     ♯ 38(+3.58) 56(+3.58) 18(+1.65)  ♭ 67(-1.57) 51(-1.57) 23(-1.57)
  ```
  On Windows you could schedule it with Task Scheduler: `cmd /c cd /d C:\path\to\lotto-tuner && npm run summary >> data\summary.log`.

## Project layout

```
server/index.mjs   Express server (API + Vite middleware or static dist/)
server/data.mjs    Download, parse and cache sources
src/games.ts       Game and matrix-era definitions
src/stats.ts       Frequency / expected / σ / χ² math
src/Gauge.tsx      SVG tuner gauge
src/Chart.tsx      SVG frequency spectrum
src/GannPanel.tsx  Gann Square of 9 panel (SVG)
src/gann.ts        Spiral geometry, Gann angle, harmonic partners
src/App.tsx        UI (tuner, tabs, auto-refresh)
src/makeTopPicks.ts  Deterministic Top 3 tickets (shared by the UI and `npm run summary`)
src/TopPicksPanel.tsx  Top 3 Picks section
src/picks.ts       Ticket generation (shared by Pick builder and Backtest)
src/backtest.ts    Walk-forward backtest with sliding counts + hypergeometric reference
src/gaps.ts        Gap / overdue statistics
src/PickBuilder.tsx, Backtest.tsx, Trend.tsx, Gaps.tsx, Pairs.tsx   tab views
src/rng.ts         Seedable PRNG (mulberry32)
server/schedule.mjs  Draw schedules and cache staleness
scripts/summary.mjs  `npm run summary`
launch-lotto-tuner.vbs, stop-lotto-tuner.vbs, create-desktop-shortcut.ps1, install-desktop-shortcut.bat, assets/*.ico   Windows launcher
data/              Cached draw history (created at runtime)
```
