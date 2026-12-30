/**
 * Block explorers for the evidence on the public pages. Wider than lib/chains.ts, which lists only
 * the chains the wallet check runs on: a finding can cite any chain.
 */

export type ExplorerChain = 'base' | 'bsc' | 'bsc-testnet' | 'ethereum' | 'arbitrum' | 'robinhood';
export type HexKind = 'address' | 'tx';

interface Explorer {
  name: string;
  /** The chain as a reader knows it. */
  chain: string;
  origin: string;
  hosts: string[];
}

export const EXPLORERS: Record<ExplorerChain, Explorer> = {
  base: { name: 'BaseScan', chain: 'Base', origin: 'https://basescan.org', hosts: ['basescan.org', 'base.blockscout.com'] },
  bsc: { name: 'BscScan', chain: 'BNB Chain', origin: 'https://bscscan.com', hosts: ['bscscan.com'] },
  'bsc-testnet': { name: 'BscScan', chain: 'BNB Chain testnet', origin: 'https://testnet.bscscan.com', hosts: ['testnet.bscscan.com'] },
  ethereum: { name: 'Etherscan', chain: 'Ethereum', origin: 'https://etherscan.io', hosts: ['etherscan.io'] },
  arbitrum: { name: 'Arbiscan', chain: 'Arbitrum', origin: 'https://arbiscan.io', hosts: ['arbiscan.io'] },
  robinhood: { name: 'Blockscout', chain: 'Robinhood Chain', origin: 'https://robinhoodchain.blockscout.com', hosts: ['robinhoodchain.blockscout.com'] },
};

/** Searches every EVM chain, for an address whose chain the text does not say. */
const ANY_CHAIN = { name: 'Blockscan', origin: 'https://blockscan.com' };

const CHAIN_OF_HOST = new Map(
  Object.entries(EXPLORERS).flatMap(([chain, e]) => e.hosts.map((h) => [h, chain as ExplorerChain] as const)),
);

export function explorerFor(chain?: ExplorerChain): { name: string; origin: string } {
  return chain ? EXPLORERS[chain] : ANY_CHAIN;
}

export function explorerUrl(kind: HexKind | 'block', value: string | number, chain?: ExplorerChain): string {
  return `${explorerFor(chain).origin}/${kind}/${value}`;
}

/** `0x1234…abcd`. Six digits a side where a look-alike address shares the usual four. */
export function shortHex(value: string, digits = 4): string {
  return value.length > digits * 2 + 3 ? `${value.slice(0, digits + 2)}…${value.slice(-digits)}` : value;
}

export interface ExplorerLink {
  chain: ExplorerChain;
  kind: HexKind;
  value: string;
}

/** What an explorer link points at, or null for any other link. */
export function readExplorerLink(href: string): ExplorerLink | null {
  const m = href.match(/^https:\/\/([a-z0-9.-]+)\/(address|tx)\/(0x[0-9a-fA-F]+)(?=$|[/?#])/);
  const chain = m && CHAIN_OF_HOST.get(m[1]!);
  if (!m || !chain) return null;
  const kind = m[2] as HexKind;
  return m[3]!.length === (kind === 'tx' ? 66 : 42) ? { chain, kind, value: m[3]! } : null;
}
