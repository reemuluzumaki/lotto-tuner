// Game + matrix-era definitions. Era dates come from the official Texas Lottery
// game history and were cross-checked against the number ranges actually present
// in the downloaded CSVs (see README "Data").

export interface Draw {
  date: string; // YYYY-MM-DD
  numbers: number[]; // in the order drawn (Texas CSV) or ascending (NY fallback)
  ball?: number; // Mega Ball
  multiplier?: number;
}

export interface GameData {
  game: GameId;
  source: string;
  sourceUrl: string;
  drawOrder: boolean;
  fetchedAt: string;
  count: number;
  first: string;
  last: string;
  draws: Draw[];
  fromCache?: boolean;
  warning?: string;
}

export type GameId = 'lottotexas' | 'megamillions';

export interface Era {
  id: string;
  label: string;
  start: string; // inclusive
  end: string | null; // inclusive, null = present
  whiteCount: number;
  whiteMax: number;
  bonus?: { label: string; short: string; max: number; from: 'ball' | 'lastNumber' };
}

export interface GameDef {
  id: GameId;
  name: string;
  accent: string;
  eras: Era[]; // newest first; eras[0] is the current matrix
}

export const GAMES: Record<GameId, GameDef> = {
  lottotexas: {
    id: 'lottotexas',
    name: 'Lotto Texas',
    accent: '#ffb347',
    eras: [
      { id: 'lt-654b', label: '6/54 · Apr 26 2006 → present (current)', start: '2006-04-26', end: null, whiteCount: 6, whiteMax: 54 },
      {
        id: 'lt-544',
        label: '5/44 + Bonus 1/44 · May 7 2003 → Apr 22 2006',
        start: '2003-05-07',
        end: '2006-04-22',
        whiteCount: 5,
        whiteMax: 44,
        bonus: { label: 'Bonus Ball', short: 'BB', max: 44, from: 'lastNumber' },
      },
      { id: 'lt-654a', label: '6/54 · Jul 19 2000 → May 3 2003', start: '2000-07-19', end: '2003-05-06', whiteCount: 6, whiteMax: 54 },
      { id: 'lt-650', label: '6/50 · Nov 14 1992 → Jul 15 2000', start: '1992-11-14', end: '2000-07-18', whiteCount: 6, whiteMax: 50 },
    ],
  },
  megamillions: {
    id: 'megamillions',
    name: 'Mega Millions',
    accent: '#ffd700',
    eras: [
      {
        id: 'mm-7024',
        label: '5/70 + Mega 1/24 · Apr 8 2025 → present (current)',
        start: '2025-04-08',
        end: null,
        whiteCount: 5,
        whiteMax: 70,
        bonus: { label: 'Mega Ball', short: 'MB', max: 24, from: 'ball' },
      },
      {
        id: 'mm-7025',
        label: '5/70 + Mega 1/25 · Oct 31 2017 → Apr 4 2025',
        start: '2017-10-31',
        end: '2025-04-07',
        whiteCount: 5,
        whiteMax: 70,
        bonus: { label: 'Mega Ball', short: 'MB', max: 25, from: 'ball' },
      },
      {
        id: 'mm-7515',
        label: '5/75 + Mega 1/15 · Oct 22 2013 → Oct 27 2017',
        start: '2013-10-22',
        end: '2017-10-30',
        whiteCount: 5,
        whiteMax: 75,
        bonus: { label: 'Mega Ball', short: 'MB', max: 15, from: 'ball' },
      },
      {
        id: 'mm-5646',
        label: '5/56 + Mega 1/46 · Jun 24 2005 → Oct 18 2013',
        start: '2005-06-24',
        end: '2013-10-21',
        whiteCount: 5,
        whiteMax: 56,
        bonus: { label: 'Mega Ball', short: 'MB', max: 46, from: 'ball' },
      },
      {
        id: 'mm-5252',
        label: '5/52 + Mega 1/52 · May 17 2002 → Jun 21 2005 (Texas file starts Dec 5 2003)',
        start: '2002-05-17',
        end: '2005-06-23',
        whiteCount: 5,
        whiteMax: 52,
        bonus: { label: 'Mega Ball', short: 'MB', max: 52, from: 'ball' },
      },
    ],
  },
};

export const inEra = (d: Draw, e: Era) => d.date >= e.start && (e.end === null || d.date <= e.end);
