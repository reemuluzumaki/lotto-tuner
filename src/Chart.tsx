import type { NumberStat, PositionStats } from './stats';
import { STATE_COLOR } from './Gauge';

interface Props {
  stats: PositionStats;
  tolerance: number;
  selected: number | null;
  onSelect: (n: number) => void;
}

/** Spectrum-analyzer style frequency chart in number order with expected line and tuned band. */
export function Chart({ stats, tolerance, selected, onSelect }: Props) {
  const nums = [...stats.numbers].sort((a, b) => a.n - b.n);
  if (!nums.length) return null;
  const W = 1000, H = 220, padL = 36, padB = 26, padT = 10;
  const maxY = Math.max(...nums.map((x) => Math.max(x.count, x.expected + (tolerance + 0.5) * x.sd)), 1);
  const bw = (W - padL - 6) / nums.length;
  const y = (v: number) => H - padB - (v / maxY) * (H - padB - padT);
  const band = (x: NumberStat, s: number) => y(Math.max(0, x.expected + s * tolerance * x.sd));
  const expPath = nums.map((x, i) => `${i ? 'L' : 'M'} ${padL + i * bw + bw / 2} ${y(x.expected)}`).join(' ');
  const hi = nums.map((x, i) => `${i ? 'L' : 'M'} ${padL + i * bw + bw / 2} ${band(x, 1)}`).join(' ');
  const lo = [...nums].reverse().map((x, i) => `L ${padL + (nums.length - 1 - i) * bw + bw / 2} ${band(x, -1)}`).join(' ');
  const step = nums.length > 40 ? 5 : nums.length > 20 ? 2 : 1;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart">
      {[0.25, 0.5, 0.75, 1].map((f) => (
        <g key={f}>
          <line x1={padL} x2={W} y1={y(maxY * f)} y2={y(maxY * f)} className="grid" />
          <text x={padL - 6} y={y(maxY * f) + 4} className="axis" textAnchor="end">
            {Math.round(maxY * f)}
          </text>
        </g>
      ))}
      <path d={`${hi} ${lo} Z`} className="tune-band" />
      {nums.map((x, i) => (
        <g key={x.n} onClick={() => onSelect(x.n)} className="bar-g">
          <rect x={padL + i * bw + 1} y={padT} width={bw - 2} height={H - padB - padT} fill="transparent" />
          <rect
            x={padL + i * bw + bw * 0.15}
            y={y(x.count)}
            width={bw * 0.7}
            height={Math.max(0, H - padB - y(x.count))}
            rx={Math.min(3, bw * 0.2)}
            fill={STATE_COLOR[x.state]}
            opacity={selected === null || selected === x.n ? 0.95 : 0.55}
            className={selected === x.n ? 'bar sel' : 'bar'}
          />
          {(x.n % step === 0 || x.n === 1) && (
            <text x={padL + i * bw + bw / 2} y={H - 8} className="axis" textAnchor="middle">
              {x.n}
            </text>
          )}
        </g>
      ))}
      <path d={expPath} className="exp-line" />
    </svg>
  );
}
