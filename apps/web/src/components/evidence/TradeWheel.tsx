import type { TradeCase } from '@/cases/types';
import { wholeDollars } from '@/lib/money';
import type { Shape } from './threads';
import { WHEEL_TALL, WHEEL_WIDE, drawWheel, radiusOf } from './wheel';

/** The money in the middle, the trades it made around it, and outsiders' trades as one dot beside it. All to one scale but the ring it came from. */
export function TradeWheel({ file, shape, label }: { file: TradeCase; shape: Shape; label: string }) {
  const tall = shape === 'tall';
  const f = tall ? WHEEL_TALL : WHEEL_WIDE;
  const { trades, money, others } = file.wheel;
  const d = drawWheel(trades, money.usd, f);
  const [x, y] = f.centre;
  const [ox, oy] = f.others;
  const line = tall ? 17 : 21;
  return (
    <svg className={`lw-svg lw-svg--${shape} wh-svg`} viewBox={`0 0 ${f.width} ${f.height}`} role="img" aria-label={label}>
      <path className="lw-glow" d={d.thread} />
      <path className="lw-passed" d={d.thread} />
      {d.dots.map((p) => (
        <path key={`${p.sold}${p.width}`} className={p.sold ? 'wh-sold' : 'wh-bought'} strokeWidth={p.width} d={p.d} />
      ))}
      <circle className="wh-real" cx={x} cy={y} r={radiusOf(money.usd, f)} />
      <circle className="wh-then" cx={x} cy={y} r={radiusOf(money.then, f)} />
      <text className="wh-text" x={x} y={y + 2 * line}>
        <tspan className="wh-sum">{wholeDollars(money.usd)}</tspan>
        <tspan x={x} dy={line}>
          then {wholeDollars(money.then)}
        </tspan>
      </text>
      <circle className="wh-ring" cx={f.owner[0]} cy={f.owner[1]} r={tall ? 9 : 12} />
      <text className="wh-text is-beside" x={tall ? f.owner[0] + 20 : f.owner[0] - 12} y={tall ? f.owner[1] + 5 : f.owner[1] + 38}>
        <tspan>{tall ? 'the first wallet' : 'the first'}</tspan>
        {!tall && (
          <tspan x={f.owner[0] - 12} dy={line}>
            wallet
          </tspan>
        )}
      </text>
      <circle className="wh-mark" cx={ox} cy={oy} r={tall ? 11 : 15} />
      <circle className="wh-out" cx={ox} cy={oy} r={radiusOf(others.usd, f)} />
      <text className={tall ? 'wh-text is-beside' : 'wh-text'} x={tall ? ox + 22 : ox} y={tall ? oy - 2 : oy + 15 + line}>
        <tspan className="wh-sum">about {wholeDollars(Math.round(others.usd / 100) * 100)}</tspan>
        <tspan x={tall ? ox + 22 : ox} dy={line}>
          by outsiders
        </tspan>
      </text>
    </svg>
  );
}
