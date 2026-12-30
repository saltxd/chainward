import { explorerFor, explorerUrl, shortHex, type ExplorerChain, type HexKind } from '@/lib/explorer';
import { CopyButton } from './CopyButton';
import './evidence.css';

export interface WalletChipProps {
  /** The whole address or transaction. */
  value: string;
  chain?: ExplorerChain;
  /** What it is, when we know. */
  label?: string;
  kind?: HexKind;
  /** The explorer page an article already cites; worked out from the chain otherwise. */
  href?: string;
  digits?: number;
}

/** One wallet or transaction: what it is, its address, a copy button and its explorer page. */
export function WalletChip({ value, chain, label, kind = 'address', href, digits = 4 }: WalletChipProps) {
  const what = kind === 'tx' ? 'transaction' : 'address';
  return (
    <span className={`chip chip--${kind}`}>
      <a
        className="chip-go"
        href={href ?? explorerUrl(kind, value, chain)}
        target="_blank"
        rel="noopener noreferrer"
        title={value}
        aria-label={`${label ?? what} ${value}, on ${href ? 'the block explorer' : explorerFor(chain).name}`}
      >
        {label && <span className="chip-label">{label}</span>}
        <span className="chip-hex">{shortHex(value, digits)}</span>
        <svg className="chip-out" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M5 11l6-6M6 5h5v5" />
        </svg>
      </a>
      <CopyButton value={value} what={`${what} ${shortHex(value, digits)}`} />
    </span>
  );
}
