import { explorerUrl, type ExplorerChain } from '@/lib/explorer';

/** The words for a payment, leading to the payment. */
export function TxLink({ hash, chain, children }: { hash: string; chain: ExplorerChain; children: string }) {
  return (
    <a href={explorerUrl('tx', hash, chain)} target="_blank" rel="noopener noreferrer" title={hash}>
      {children}
    </a>
  );
}
