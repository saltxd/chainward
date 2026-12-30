import { OPERATOR_TEXT, confidenceOf, operatorId } from '@/cases/confidence';
import type { CaseFile } from '@/cases/types';
import { count, wholeDollars } from '@/lib/money';
import { ChainBadge, CheckedAt } from './ChainBadge';
import { ConfidenceBlock } from './ConfidenceBlock';
import { TALL, WIDE, drawThreads, type Thread } from './threads';
import { WalletChip } from './WalletChip';
import './evidence.css';

function Threads({ threads, shape, label }: { threads: Thread[]; shape: 'wide' | 'tall'; label: string }) {
  const f = shape === 'tall' ? TALL : WIDE;
  const d = drawThreads(threads, f);
  const mark = (n: number, [x, y]: [number, number]) => (
    <text x={x} y={y} className="lw-no">
      {n}
    </text>
  );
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
        <g key={`${x} ${y}`}>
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

/**
 * Why a group of wallets is really one operator, in one picture: threads of payments that leave one
 * account and gather at one address. The verdict and the dollars stand in words above it, so nobody
 * has to read the drawing to get the point.
 */
export function LinkedWallets({ file, image, as: Heading = 'h2' }: { file: CaseFile; image?: string; as?: 'h2' | 'h3' }) {
  const { linked, signals, checks, caveat } = file;
  const level = confidenceOf(linked.ties);
  const summary = `${linked.steps.map((s) => `${s.when}: ${s.title}. ${s.text}`).join(' ')}`;
  return (
    <figure className="ev lw" id="linked-wallets" data-program={file.program}>
      <figcaption className="ev-head">
        <Heading className="ev-verdict press-display">{linked.verdict}</Heading>
        <p className="ev-sub">
          {linked.wallets} wallets, {OPERATOR_TEXT[level]}.
        </p>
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
          <Threads threads={linked.threads} shape="wide" label={summary} />
          <Threads threads={linked.threads} shape="tall" label={summary} />
          <ul className="lw-key">
            <li>
              <i className="key-pay" /> Paid the next wallet
            </li>
            <li>
              <i className="key-twin" /> Hired only each other, most paid seconds apart
            </li>
            <li>
              <i className="key-hit" /> Cashed out to the one address
            </li>
          </ul>
        </div>
        <div className="lw-panel">
          <dl className="lw-facts">
            <div className="lw-fact--money">
              <dt>Dollars flagged</dt>
              <dd>
                {wholeDollars(linked.flaggedUsd)}
                <span>{linked.flaggedText}</span>
              </dd>
            </div>
            <div>
              <dt>Wallets in the group</dt>
              <dd>{count(linked.wallets)}</dd>
            </div>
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
      </div>
    </figure>
  );
}
