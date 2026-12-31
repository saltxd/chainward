import type { TradeCase } from '@/cases/types';
import { count } from '@/lib/money';
import { drawCrowd } from './crowd';
import type { Shape } from './threads';
import { WalletChip } from './WalletChip';
import './evidence.css';

function Crowd({ crowd, shape }: { crowd: TradeCase['crowd']; shape: Shape }) {
  const tall = shape === 'tall';
  const d = drawCrowd(crowd.payers.map((p) => p.paid), crowd.outsiders, shape);
  const line = tall ? 17 : 21;
  const pin = ([x, y]: [number, number], size: number, first = false) => (
    <g>
      <circle className={first ? 'lw-end-halo' : 'td-halo'} cx={x} cy={y} r={size * 1.85} />
      <circle className="lw-end" cx={x} cy={y} r={size} />
    </g>
  );
  return (
    <svg className={`lw-svg lw-svg--${shape} td-svg`} viewBox={`0 0 ${d.width} ${d.height}`} role="img" aria-label={`${crowd.verdict} ${crowd.text}`}>
      <path className="td-rays" d={d.rays} />
      <path className="lw-glow" d={d.threads} />
      <path className="lw-passed" d={d.threads} />
      <path className="td-paid" d={d.paid} />
      <path className="td-loose" d={d.loose} />
      {d.hubs.map(([x, y]) => (
        <circle key={x} className="td-hub" cx={x} cy={y} r={tall ? 5.5 : 8} />
      ))}
      {pin(d.second, tall ? 4 : 6)}
      {pin(d.owner, tall ? 7 : 9, true)}
      <text className="wh-text" x={d.second[0]} y={d.second[1] - (tall ? 32 : 36)}>
        <tspan className="wh-sum">{count(crowd.second)} large trades</tspan>
        <tspan x={d.second[0]} dy={line}>
          the second wallet
        </tspan>
      </text>
      <text className="wh-text" x={d.owner[0]} y={d.owner[1] + (tall ? 32 : 42)}>
        the first wallet
      </text>
      <text className="wh-text" x={d.others[0]} y={d.others[1] - (tall ? 18 : 24)}>
        <tspan className="wh-sum">{crowd.outsiders} outsiders</tspan>
      </text>
    </svg>
  );
}

/** Who a token's traders are: the ones that got their money from one wallet, on its threads, and the rest without any. */
export function Traders({ crowd, as: Heading = 'h2' }: { crowd: TradeCase['crowd']; as?: 'h2' | 'h3' }) {
  return (
    <figure className="ev td" id="traders">
      <figcaption className="ev-head">
        <Heading className="ev-verdict press-display">{crowd.verdict}</Heading>
        <p className="ev-sub">{crowd.sub}</p>
      </figcaption>
      <div className="td-plot">
        <Crowd crowd={crowd} shape="wide" />
        <Crowd crowd={crowd} shape="tall" />
      </div>
      <ul className="lw-key">
        <li>
          <i className="key-pay" /> Money from the first wallet
        </li>
        <li>
          <i className="key-dot key-dot--ring" /> Passed it on, did not trade
        </li>
        <li>
          <i className="key-dot" /> A trader who got it
        </li>
        <li>
          <i className="key-dot key-dot--some" /> An outsider
        </li>
      </ul>
      <div className="ev-foot td-foot">
        <p>{crowd.text}</p>
        <p className="td-note">{crowd.note}</p>
        <p className="td-chips">
          {crowd.payers.map(({ node }) => (
            <WalletChip key={node.address} value={node.address} chain={node.chain} label={node.label} />
          ))}
        </p>
      </div>
    </figure>
  );
}
