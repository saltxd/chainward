import { EXPLORERS, explorerUrl, type ExplorerChain } from '@/lib/explorer';
import { count } from '@/lib/money';
import './evidence.css';

/** The chain's name with its mark, drawn in ink: the page keeps its one red. */
export function ChainBadge({ chain }: { chain: ExplorerChain }) {
  return (
    <span className="badge">
      <svg viewBox="0 0 12 12" aria-hidden="true">
        {chain === 'base' ? <path d="M6 .5a5.5 5.5 0 1 1-5.4 6.4h7V5.1h-7A5.5 5.5 0 0 1 6 .5z" /> : <path d="M6 0l6 6-6 6-6-6zm0 3.4L3.4 6 6 8.6 8.6 6z" />}
      </svg>
      {EXPLORERS[chain].chain}
    </span>
  );
}

export interface ChainCheck {
  chain: ExplorerChain;
  /** The last block we read. */
  block: number;
}

/** Which chains were read, and up to which block. */
export function CheckedAt({ checks }: { checks: ChainCheck[] }) {
  return (
    <ul className="checked" aria-label="Checked on">
      {checks.map(({ chain, block }) => (
        <li key={chain}>
          <ChainBadge chain={chain} /> checked at block{' '}
          <a href={explorerUrl('block', block, chain)} target="_blank" rel="noopener noreferrer" className="mono">
            {count(block)}
          </a>
        </li>
      ))}
    </ul>
  );
}
