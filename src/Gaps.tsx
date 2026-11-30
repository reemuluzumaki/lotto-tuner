import { useState } from 'react';
import type { PositionStats } from './stats';
import type { GapStat } from './gapStats';
import { STATE_COLOR } from './Gauge';
import { sign } from './util';

interface Props {
  stats: PositionStats;
  gaps: Map<number, GapStat>;
  selN: number | null;
  onSelect: (n: number) => void;
}

type Col = 'n' | 'state' | 'hits' | 'current' | 'expectedGap' | 'avgGap' | 'maxGap' | 'z' | 'pAtLeast';
const COLS: { id: Col; label: string; title?: string }[] = [
  { id: 'n', label: 'No.' },
  { id: 'state', label: 'Tuner' },
  { id: 'hits', label: 'Hits' },
  { id: 'current', label: 'Current gap', title: 'Draws since the last hit' },
  { id: 'expectedGap', label: 'Expected gap', title: 'Geometric mean (1−p)/p' },
  { id: 'avgGap', label: 'Avg gap', title: 'Mean of completed gaps in the window' },
  { id: 'maxGap', label: 'Max gap' },
  { id: 'z', label: 'Gap z', title: '(current − expected) / √(1−p)/p' },
  { id: 'pAtLeast', label: 'P(gap ≥ this)', title: '(1−p)^current' },
];
const ORDER = { flat: 0, tuned: 1, sharp: 2 };

export function Gaps({ stats, gaps, selN, onSelect }: Props) {
  const [sort, setSort] = useState<{ col: Col; desc: boolean }>({ col: 'z', desc: true });
  const rows = stats.numbers.map((s) => ({ s, g: gaps.get(s.n)! })).filter((r) => r.g);
  const val = (r: (typeof rows)[number], c: Col): number =>
    c === 'state' ? ORDER[r.s.state] : c === 'hits' ? r.g.hits : c === 'n' ? r.s.n : c === 'avgGap' ? r.g.avgGap ?? -1 : (r.g[c] as number);
  rows.sort((a, b) => (val(a, sort.col) - val(b, sort.col)) * (sort.desc ? -1 : 1) || a.s.n - b.s.n);
  const click = (c: Col) => setSort((s) => ({ col: c, desc: s.col === c ? !s.desc : c !== 'n' && c !== 'pAtLeast' }));
  return (
    <div>
      <p className="muted tiny">
        Gap = draws since the number last landed on <b>{stats.pos.label}</b> in the analysed window. A fair draw makes gaps geometric with mean (1−p)/p; gap z &gt; 0 means “overdue” versus that average, z &lt; 0 means it hit recently.
        Overdue numbers are not more likely to come next. The big tuner shows the gap z as the amber inner needle.
      </p>
      <div className="gap-table-wrap">
        <table className="gann-table gap-table">
          <thead>
            <tr>
              {COLS.map((c) => (
                <th key={c.id} title={c.title} onClick={() => click(c.id)} className="sortable">
                  {c.label} {sort.col === c.id ? (sort.desc ? '▼' : '▲') : ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ s, g }) => (
              <tr key={s.n} className={s.n === selN ? 'selrow' : ''} onClick={() => onSelect(s.n)}>
                <td><b style={{ color: STATE_COLOR[s.state] }}>{s.n}</b></td>
                <td style={{ color: STATE_COLOR[s.state] }}>{s.state === 'flat' ? '♭' : s.state === 'sharp' ? '♯' : '●'} {sign(s.z, 1)}σ</td>
                <td>{g.hits}</td>
                <td>{g.neverHit ? `≥${g.current}` : g.current}</td>
                <td>{g.expectedGap.toFixed(1)}</td>
                <td>{g.avgGap === null ? '–' : g.avgGap.toFixed(1)}</td>
                <td>{g.maxGap}</td>
                <td style={{ color: g.z > 1 ? '#ffb347' : g.z < -0.5 ? '#9cc7ff' : undefined }}>{sign(g.z)}</td>
                <td>{g.pAtLeast < 0.001 ? '<0.001' : g.pAtLeast.toFixed(3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
