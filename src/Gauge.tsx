import type { TuneState } from './stats';

const SWEEP = 62; // degrees either side of center at ±50 cents

function polar(cx: number, cy: number, r: number, deg: number) {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.sin(a), cy - r * Math.cos(a)] as const;
}
function arc(cx: number, cy: number, r: number, d0: number, d1: number) {
  const [x0, y0] = polar(cx, cy, r, d0);
  const [x1, y1] = polar(cx, cy, r, d1);
  return `M ${x0} ${y0} A ${r} ${r} 0 ${Math.abs(d1 - d0) > 180 ? 1 : 0} 1 ${x1} ${y1}`;
}
const c2deg = (c: number) => (Math.max(-50, Math.min(50, c)) / 50) * SWEEP;

export const STATE_COLOR: Record<TuneState, string> = { flat: '#3fa9ff', tuned: '#39ff88', sharp: '#ff6b3d' };
export const STATE_LABEL: Record<TuneState, string> = { flat: '♭ FLAT', tuned: '● TUNED', sharp: '♯ SHARP' };

interface Props {
  cents: number | null;
  tolCents: number;
  state: TuneState | null;
  value?: string;
  sub?: string;
  size?: 'lg' | 'sm';
  idPrefix: string;
  /** secondary 'gap' needle: gap z mapped to the same ±3σ face */
  gapCents?: number | null;
  gapText?: string;
}

export function Gauge({ cents, tolCents, state, value, sub, size = 'lg', idPrefix, gapCents = null, gapText }: Props) {
  const lg = size === 'lg';
  const W = 400, H = lg ? (gapCents !== null ? 392 : 370) : 330;
  const cx = 200, cy = 200, r = 168;
  const deg = cents === null ? 0 : c2deg(cents);
  const tolDeg = c2deg(tolCents);
  const color = state ? STATE_COLOR[state] : '#666';
  const ticks = [];
  for (let c = -50; c <= 50; c += 5) {
    const major = c % 10 === 0;
    const d = c2deg(c);
    const [x0, y0] = polar(cx, cy, r - (major ? 22 : 12), d);
    const [x1, y1] = polar(cx, cy, r - 2, d);
    ticks.push(<line key={c} x1={x0} y1={y0} x2={x1} y2={y1} className={major ? 'tick major' : 'tick'} />);
    if (major && lg) {
      const [tx, ty] = polar(cx, cy, r - 38, d);
      ticks.push(
        <text key={`t${c}`} x={tx} y={ty + 4} className="tick-label">
          {c > 0 ? `+${c}` : c}
        </text>,
      );
    }
  }
  const [fx, fy] = polar(cx, cy, r + 8, -SWEEP);
  const [sx, sy] = polar(cx, cy, r + 8, SWEEP);
  const glow = `url(#${idPrefix}-glow)`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={`gauge gauge-${size}`} role="img" aria-label={state ? `${value} ${state}` : 'no selection'}>
      <defs>
        <radialGradient id={`${idPrefix}-face`} cx="50%" cy="55%" r="80%">
          <stop offset="0%" stopColor="#1d2430" />
          <stop offset="100%" stopColor="#0b0e13" />
        </radialGradient>
        <filter id={`${idPrefix}-glow`} filterUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
          <feGaussianBlur stdDeviation="4" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <linearGradient id={`${idPrefix}-flat`} gradientUnits="userSpaceOnUse" x1={fx} x2={cx} y1="0" y2="0">
          <stop offset="0%" stopColor="#1b5fff" />
          <stop offset="100%" stopColor="#3fa9ff" stopOpacity="0.25" />
        </linearGradient>
        <linearGradient id={`${idPrefix}-sharp`} gradientUnits="userSpaceOnUse" x1={cx} x2={sx} y1="0" y2="0">
          <stop offset="0%" stopColor="#ff6b3d" stopOpacity="0.25" />
          <stop offset="100%" stopColor="#ff2d2d" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width={W - 4} height={H - 4} rx="22" fill={`url(#${idPrefix}-face)`} stroke="#2a3340" />
      <path d={arc(cx, cy, r + 8, -SWEEP, -tolDeg)} stroke={`url(#${idPrefix}-flat)`} className="band" />
      <path d={arc(cx, cy, r + 8, tolDeg, SWEEP)} stroke={`url(#${idPrefix}-sharp)`} className="band" />
      <path d={arc(cx, cy, r + 8, -tolDeg, tolDeg)} stroke="#39ff88" className="band band-tuned" filter={glow} />
      {ticks}
      <text x={fx + 6} y={fy + 42} className="flatsharp" fill="#3fa9ff">♭</text>
      <text x={sx - 6} y={sy + 42} className="flatsharp" fill="#ff6b3d">♯</text>
      {value !== undefined && (
        <text x={cx} y={cy + (lg ? 100 : 104)} className={`readout readout-${size}`} fill={color} filter={glow}>
          {value}
        </text>
      )}
      {sub && (
        <text x={cx} y={cy + (lg ? 132 : 122)} className="readout-sub">
          {sub}
        </text>
      )}
      {gapCents !== null && (
        <g className="gap-ind">
          <path d={arc(cx, cy, 92, -SWEEP, SWEEP)} className="gap-arc" />
          {[-50, -25, 0, 25, 50].map((c) => {
            const [a0, b0] = polar(cx, cy, 86, c2deg(c));
            const [a1, b1] = polar(cx, cy, 98, c2deg(c));
            return <line key={c} x1={a0} y1={b0} x2={a1} y2={b1} className="gap-tick" />;
          })}
          <text x={polar(cx, cy, 92, -SWEEP)[0] + 4} y={polar(cx, cy, 92, -SWEEP)[1] + 16} className="gap-lbl" textAnchor="middle">recent</text>
          <text x={polar(cx, cy, 92, SWEEP)[0] - 4} y={polar(cx, cy, 92, SWEEP)[1] + 16} className="gap-lbl" textAnchor="middle">overdue</text>
          <text x={cx} y={cy - 62} className="gap-lbl gap-title" textAnchor="middle">GAP</text>
          <g className="needle" style={{ transform: `rotate(${c2deg(gapCents)}deg)`, transformOrigin: `${cx}px ${cy}px` }}>
            <line x1={cx} y1={cy} x2={cx} y2={cy - 88} className="gap-needle" />
            <path d={`M ${cx - 5} ${cy - 84} L ${cx} ${cy - 98} L ${cx + 5} ${cy - 84} Z`} fill="#ffb347" />
          </g>
          {gapText && (
            <text x={cx} y={cy + 172} className="gap-text" textAnchor="middle">{gapText}</text>
          )}
        </g>
      )}
      <g className="needle-wobble" style={{ transformOrigin: `${cx}px ${cy}px` }}>
        <g className="needle" style={{ transform: `rotate(${deg}deg)`, transformOrigin: `${cx}px ${cy}px` }}>
          <line x1={cx} y1={cy + 16} x2={cx} y2={cy - r + 6} stroke={color} strokeWidth={lg ? 3.5 : 5} strokeLinecap="round" filter={glow} />
        </g>
      </g>
      <circle cx={cx} cy={cy} r={lg ? 11 : 14} fill="#151a22" stroke={color} strokeWidth="3" />
      {lg && (
        <g className="leds">
          <path d={`M ${cx - 70} ${cy + 152} l 22 -11 v 22 z`} className={state === 'flat' ? 'led on' : 'led'} fill={state === 'flat' ? STATE_COLOR.flat : '#222a35'} />
          <circle cx={cx} cy={cy + 152} r="9" className={state === 'tuned' ? 'led on' : 'led'} fill={state === 'tuned' ? STATE_COLOR.tuned : '#222a35'} />
          <path d={`M ${cx + 70} ${cy + 152} l -22 -11 v 22 z`} className={state === 'sharp' ? 'led on' : 'led'} fill={state === 'sharp' ? STATE_COLOR.sharp : '#222a35'} />
        </g>
      )}
    </svg>
  );
}
