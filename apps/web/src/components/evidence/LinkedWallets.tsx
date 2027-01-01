import { OPERATOR_TEXT, confidenceOf, operatorId } from '@/cases/confidence';
import type { AgentCase, CaseFile } from '@/cases/types';
import { count, wholeDollars } from '@/lib/money';
import { AGENTS_TALL, AGENTS_WIDE, drawAgents } from './agents';
import { ChainBadge, CheckedAt } from './ChainBadge';
import { ConfidenceBlock } from './ConfidenceBlock';
import { Fold } from './Fold';
import { LookCloser } from './LookCloser';
import { spotsOf } from './spots';
import { TALL, WIDE, drawThreads, type Shape, type Thread } from './threads';
import { TokenStrand } from './TokenStrand';
import { TradeWheel } from './TradeWheel';
import { WalletChip } from './WalletChip';
import './evidence.css';

/** The number of a step, beside the part of the tall drawing it tells. */
const mark = (n: number, [x, y]: [number, number]) => (
  <text x={x} y={y} className="lw-no">
    {n}
  </text>
);

function Threads({ threads, shape, label }: { threads: Thread[]; shape: Shape; label: string }) {
  const f = shape === 'tall' ? TALL : WIDE;
  const d = drawThreads(threads, f);
  return (
    <svg className={`lw-svg lw-svg--${shape}`} viewBox={`0 0 ${f.width} ${f.height}`} role="img" aria-label={label}>
      <path className="lw-funded" d={d.funded} />
      <path className="lw-cashed" d={d.cashed} />
      <path className="lw-glow" d={d.passed} />
      <path className="lw-passed" d={d.passed} />
      <path className="lw-twins" d={d.twins} />
      <path className="lw-wallets" d={d.wallets} />
      <path className="lw-halo" d={d.cashedWallets} />
      <path className="lw-hit" d={d.cashedWallets} />
      {[d.account, d.collector].map(([x, y]) => (
        <g key={`${x} ${y}`} className="lw-pin" style={{ transformOrigin: `${x}px ${y}px` }}>
          <circle className="lw-end-halo" cx={x} cy={y} r={shape === 'tall' ? 13 : 17} />
          <circle className="lw-end" cx={x} cy={y} r={shape === 'tall' ? 7 : 9} />
        </g>
      ))}
      {shape === 'tall' ? (
        <>
          {mark(1, [d.account[0] + 34, d.account[1] + 6])}
          {mark(2, [f.width - 10, f.height * 0.46])}
          {mark(3, [d.collector[0] + 34, d.collector[1] + 6])}
        </>
      ) : null}
    </svg>
  );
}

function Agents({ file, shape, label }: { file: AgentCase; shape: Shape; label: string }) {
  const tall = shape === 'tall';
  const f = tall ? AGENTS_TALL : AGENTS_WIDE;
  const d = drawAgents(file.linked.crowd, file.agents.map((a) => a.sweeps.count), f);
  return (
    <svg className={`lw-svg lw-svg--${shape} ag-svg`} viewBox={`0 0 ${f.width} ${f.height}`} role="img" aria-label={label}>
      <path className="ag-bands" d={d.bands} />
      <path className="ag-all" d={d.all} />
      <path className="ag-some" d={d.some} />
      <path className="ag-sweeps" d={d.sweeps} />
      {d.agents.map(([x, y], i) => {
        const agent = file.agents[i]!;
        return (
          <g key={agent.address} className="lw-pin" style={{ transformOrigin: `${x}px ${y}px` }}>
            <circle className="lw-end-halo" cx={x} cy={y} r={tall ? 9 : 11} />
            <circle className="lw-end" cx={x} cy={y} r={tall ? 4.5 : 5.5} />
            <text className="ag-name" x={x} y={y - (tall ? 17 : 20)}>
              {tall ? agent.short : agent.name}
            </text>
          </g>
        );
      })}
      <g className="lw-pin" style={{ transformOrigin: `${d.owner[0]}px ${d.owner[1]}px` }}>
        <circle className="lw-end-halo" cx={d.owner[0]} cy={d.owner[1]} r={tall ? 13 : 17} />
        <circle className="lw-end" cx={d.owner[0]} cy={d.owner[1]} r={tall ? 7 : 9} />
      </g>
      {tall ? (
        <>
          {mark(1, [f.width - 14, 24])}
          {mark(2, [f.width - 8, f.agents + 34])}
          {mark(3, [d.owner[0] + 34, d.owner[1] + 6])}
        </>
      ) : null}
    </svg>
  );
}

/** The drawing alone, in the shape for a wide or a narrow screen. Beside other findings a piece of a long one is enough. */
export function Drawing({ file, shape, label, piece }: { file: CaseFile; shape: Shape; label: string; piece?: boolean }) {
  if (file.kind === 'agents') return <Agents file={file} shape={shape} label={label} />;
  if (file.kind === 'trades') return <TradeWheel file={file} shape={shape} label={label} />;
  if (file.kind === 'strand') return <TokenStrand beads={file.strand.beads} shape={shape} label={label} piece={piece ? file.strand.piece : undefined} />;
  return <Threads threads={file.linked.threads} shape={shape} label={label} />;
}

const KEYS: Record<CaseFile['kind'], [string, string][]> = {
  threads: [
    ['key-pay', 'Paid the next wallet'],
    ['key-twin', 'Hired only each other, most paid seconds apart'],
    ['key-hit', 'Cashed out to the one address'],
  ],
  agents: [
    ['key-dot', 'A buyer that paid all four agents'],
    ['key-dot key-dot--some', 'A buyer that skipped at least one'],
    ['key-sweep', 'One payment to the owner'],
  ],
  trades: [
    ['key-dot key-dot--hot', 'It bought'],
    ['key-dot key-dot--sold', 'It sold'],
    ['key-dot', 'The money it had for that'],
    ['key-none', 'Every dot is as large as its dollars'],
  ],
  strand: [
    ['key-pay', 'The pot, from one token to the next'],
    ['key-name', 'Uses the name of a company, a product or a person'],
    ['key-name key-name--plain', 'Any other name'],
    ['key-none', 'The larger a name, the more was traded in it'],
  ],
};

/**
 * Why wallets or sellers that look separate are really one operator, in one picture. The verdict and
 * the dollars stand in words above it, so nobody has to read the drawing to get the point.
 */
export function LinkedWallets({ file, image, as: Heading = 'h2' }: { file: CaseFile; image?: string; as?: 'h2' | 'h3' }) {
  const { linked, signals, checks, caveat } = file;
  const level = confidenceOf(linked.ties);
  const summary = `${linked.steps.map((s) => `${s.when}: ${s.title}. ${s.text}`).join(' ')}`;
  const drawn = (
    <>
      <Drawing file={file} shape="wide" label={summary} />
      <Drawing file={file} shape="tall" label={summary} />
    </>
  );
  return (
    <figure className="ev lw" id="linked-wallets" data-program={file.program} data-kind={file.kind}>
      <figcaption className="ev-head">
        <Heading className="ev-verdict press-display">{linked.verdict}</Heading>
        <p className="ev-sub">
          {linked.who}, {OPERATOR_TEXT[level]}.
        </p>
        {linked.about && <p className="ev-text">{linked.about}</p>}
      </figcaption>
      <div className="lw-body">
        <div className="lw-plot">
          <ol className="lw-steps">
            {linked.steps.map((s) => (
              <li key={s.title}>
                <span className="lw-when">{s.when}</span>
                <b>{s.title}</b>
                <span className="lw-text">{s.text}</span>
                {s.node && <WalletChip value={s.node.address} chain={s.node.chain} label={s.node.label} digits={s.node.digits} />}
              </li>
            ))}
          </ol>
          <LookCloser finding={file.slug} verdict={linked.verdict} {...spotsOf(file)}>
            {file.kind === 'strand' ? (
              <Fold more={`Show all ${count(file.strand.beads.length)} tokens`} less="Show less">
                {drawn}
              </Fold>
            ) : (
              drawn
            )}
          </LookCloser>
          <ul className="lw-key">
            {KEYS[file.kind].map(([mark, text]) => (
              <li key={mark}>
                <i className={mark} /> {text}
              </li>
            ))}
          </ul>
        </div>
        <div className="lw-panel">
          <dl className="lw-facts">
            <div className={linked.flaggedUsd < 1e9 ? 'lw-fact--money' : 'lw-fact--money lw-fact--long'}>
              <dt>{linked.flaggedLabel ?? 'Dollars flagged'}</dt>
              <dd>
                {wholeDollars(linked.flaggedUsd)}
                <span>{linked.flaggedText}</span>
              </dd>
            </div>
            {linked.facts.map((f) => (
              <div key={f.name}>
                <dt>{f.name}</dt>
                <dd>{count(f.value)}</dd>
              </div>
            ))}
            <div>
              <dt>Chain</dt>
              <dd>
                <ChainBadge chain={linked.chain} />
              </dd>
            </div>
            <div>
              <dt>Operator</dt>
              <dd className="mono">{operatorId(file.operatorAnchor)}</dd>
            </div>
          </dl>
          <ConfidenceBlock level={level} signals={signals} caveat={caveat} />
        </div>
      </div>
      <div className="ev-foot">
        <p>{linked.note}</p>
        <CheckedAt checks={checks.filter((c) => c.chain === linked.chain)} />
        {image && (
          <a href={image} target="_blank" rel="noopener">
            Save this as a picture
          </a>
        )}
        {file.kind === 'strand' && <a href={file.strand.list}>All {count(file.strand.beads.length)} tokens as a list</a>}
      </div>
    </figure>
  );
}
