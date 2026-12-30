import type { AgentCase, FlowEnd } from '@/cases/types';
import { dollars, wholeDollars } from '@/lib/money';
import { FLOW_TALL, FLOW_WIDE, drawFlow, type Bar } from './agents';
import { WalletChip } from './WalletChip';
import './evidence.css';

function Ends({ ends, bars, side }: { ends: FlowEnd[]; bars: Bar[]; side: 'from' | 'to' }) {
  return (
    <ul className={`af-ends af-ends--${side}`}>
      {ends.map((end, i) => (
        // Beside the wide drawing each label stands level with its bar.
        <li key={end.text} className={i === 0 ? 'is-main' : undefined} style={{ '--at': `${(bars[i]!.at * 100).toFixed(1)}%` } as React.CSSProperties}>
          <b>{dollars(end.usd)}</b>
          <span>{end.text}</span>
          <WalletChip value={end.node.address} chain={end.node.chain} label={end.node.label} digits={end.node.digits} />
        </li>
      ))}
    </ul>
  );
}

function Flow({ file, shape }: { file: AgentCase; shape: 'wide' | 'tall' }) {
  const tall = shape === 'tall';
  const f = tall ? FLOW_TALL : FLOW_WIDE;
  const d = drawFlow(file.agents, f);
  const [width, height] = tall ? [f.breadth, f.length] : [f.length, f.breadth];
  return (
    <svg className={`af-svg af-svg--${shape}`} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {d.into.map((path, i) => (
        <path key={path} className={`af-into${i ? ' af-into--prize' : ''}`} d={path} />
      ))}
      {d.out.map((path, i) => (
        <path key={path} className={`af-out${i ? ' af-out--rest' : ''}`} d={path} />
      ))}
      {[...d.from, ...d.agents, ...d.to].map((b) => (
        <rect key={`${b.x} ${b.y}`} className="af-bar" x={b.x} y={b.y} width={b.width} height={b.height} />
      ))}
      {file.agents.map((agent, i) => {
        const b = d.agents[i]!;
        const came = agent.from.reduce((x, y) => x + y, 0);
        const [x, y] = tall ? [b.x + b.width / 2, b.y - 25] : [b.x - 12, b.y + b.height / 2 - 4];
        return (
          <text key={agent.address} className="af-name" x={x} y={y}>
            {agent.short}
            <tspan x={x} dy="1.2em">
              {wholeDollars(came)}
            </tspan>
          </text>
        );
      })}
    </svg>
  );
}

/** Where the agents' money came from and went, to scale: the wide red bands are what one wallet took. */
export function AgentFlow({ file }: { file: AgentCase }) {
  const { flow } = file;
  const { from, to } = drawFlow(file.agents, FLOW_WIDE);
  return (
    <figure className="ev af" id="money-flow">
      <figcaption className="ev-head">
        <h2 className="ev-verdict press-display">{flow.verdict}</h2>
      </figcaption>
      <div className="af-body">
        <Ends ends={flow.from} bars={from} side="from" />
        <Flow file={file} shape="wide" />
        <Flow file={file} shape="tall" />
        <Ends ends={flow.to} bars={to} side="to" />
      </div>
      <p className="ev-text af-rest">{flow.rest}</p>
    </figure>
  );
}
