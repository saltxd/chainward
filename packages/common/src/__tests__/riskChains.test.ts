import { describe, expect, it } from 'vitest';
import {
  RISK_CHAINS,
  RISK_CHAIN_IDS,
  isHighVolumeContract,
  isRiskChainId,
  parseRiskChain,
  riskChainAddressUrl,
  riskChainExplorerApiKey,
  riskChainLogRpcs,
  riskChainRpcs,
  riskChainStablecoin,
  riskChainTxUrl,
} from '../constants/riskChains.js';

describe('risk chain registry', () => {
  it('registers base and bsc with consistent ids and chain ids', () => {
    expect(RISK_CHAIN_IDS).toEqual(['base', 'bsc']);
    for (const id of RISK_CHAIN_IDS) expect(RISK_CHAINS[id].id).toBe(id);
    expect(RISK_CHAINS.base.chainId).toBe(8453);
    expect(RISK_CHAINS.bsc.chainId).toBe(56);
    expect(RISK_CHAINS.bsc.nativeSymbol).toBe('BNB');
  });

  it('carries the BSC contract set the check depends on', () => {
    expect(riskChainStablecoin('bsc', 'USDC')).toEqual({
      symbol: 'USDC',
      address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
      decimals: 18,
    });
    expect(riskChainStablecoin('bsc', 'USDT')?.address).toBe('0x55d398326f99059fF775485246999027B3197955');
    expect(RISK_CHAINS.bsc.wrappedNative.address).toBe('0xbb4CdB9CBd36B01bD1cBaEbF2De08d9173bc095c');
    expect(RISK_CHAINS.bsc.identityRegistry).toBe('0x8004A169FB4a3325136EB29fA0ceB6D2e539a432');
    // Base USDC is 6 decimals, BSC USDC is 18 — the balance math must not assume 6.
    expect(riskChainStablecoin('base', 'USDC')?.decimals).toBe(6);
  });

  it('knows which optional sources exist per chain', () => {
    expect(RISK_CHAINS.base.sources).toEqual({ acp: true, attestation: 'eas' });
    expect(RISK_CHAINS.bsc.sources).toEqual({ acp: false, attestation: null });
    expect(RISK_CHAINS.base.blockscoutUrl).toBeDefined();
    expect(RISK_CHAINS.bsc.blockscoutUrl).toBeUndefined();
  });

  it('keeps high-volume contract lists lowercase and matches case-insensitively', () => {
    for (const id of RISK_CHAIN_IDS) {
      for (const a of RISK_CHAINS[id].highVolumeContracts) expect(a).toBe(a.toLowerCase());
    }
    expect(isHighVolumeContract('bsc', '0x10ED43C718714eb63d5aA57B78B54704E256024E')).toBe(true);
    // The ERC-4337 entrypoints are shared across chains.
    expect(isHighVolumeContract('base', '0x0000000071727De22E5E9d8BAf0edAc6f37da032')).toBe(true);
    expect(isHighVolumeContract('bsc', '0x0000000071727De22E5E9d8BAf0edAc6f37da032')).toBe(true);
    expect(isHighVolumeContract('bsc', '0x' + '1'.repeat(40))).toBe(false);
  });

  it('builds explorer links per chain', () => {
    expect(riskChainTxUrl('bsc', '0xabc')).toBe('https://bscscan.com/tx/0xabc');
    expect(riskChainAddressUrl('bsc', '0xdef')).toBe('https://bscscan.com/address/0xdef');
    expect(riskChainAddressUrl('base', '0xdef')).toBe('https://basescan.org/address/0xdef');
  });

  it('parses chain input: default for absent, null for unknown', () => {
    expect(parseRiskChain(undefined)).toBe('base');
    expect(parseRiskChain('')).toBe('base');
    expect(parseRiskChain('bsc')).toBe('bsc');
    expect(parseRiskChain('BSC')).toBeNull();
    expect(parseRiskChain('solana')).toBeNull();
    expect(isRiskChainId('bsc')).toBe(true);
    expect(isRiskChainId(56)).toBe(false);
  });

  it('resolves the BSC RPC list from env with keyless defaults', () => {
    // Spans measured 2026-12-02: Sentio refuses 1,001 blocks (HTTP 429), nownodes reads 5,000.
    expect(riskChainRpcs('bsc', {})).toEqual([
      { url: 'https://rpc.sentio.xyz/bsc', logChunkBlocks: 1_000 },
      { url: 'https://public-bsc.nownodes.io', logChunkBlocks: 5_000 },
      { url: 'https://56.rpc.thirdweb.com', logChunkBlocks: 1_000 },
    ]);

    const custom = riskChainRpcs('bsc', {
      BSC_RPC_URL: 'https://my-node.example/bsc',
      BSC_RPC_LOG_CHUNK_BLOCKS: '2500',
      BSC_RPC_FALLBACK_URLS: 'https://a.example, https://b.example,',
    });
    expect(custom).toEqual([
      { url: 'https://my-node.example/bsc', logChunkBlocks: 2500 },
      { url: 'https://a.example', logChunkBlocks: 1_000 },
      { url: 'https://b.example', logChunkBlocks: 1_000 },
    ]);
  });

  it('orders the endpoints for a log scan by span, widest first, so a scan makes the fewest calls', () => {
    expect(riskChainLogRpcs('bsc', {}).map((r) => [r.url, r.logChunkBlocks])).toEqual([
      ['https://public-bsc.nownodes.io', 5_000],
      ['https://rpc.sentio.xyz/bsc', 1_000],
      ['https://56.rpc.thirdweb.com', 1_000],
    ]);
    // The same endpoints as the point-read list, only reordered.
    expect(new Set(riskChainLogRpcs('bsc', {}).map((r) => r.url))).toEqual(new Set(riskChainRpcs('bsc', {}).map((r) => r.url)));
    expect(riskChainLogRpcs('base', {})).toEqual(riskChainRpcs('base', {}));
  });

  it("keeps an operator's own RPC first for log scans, whatever its span", () => {
    const rpcs = riskChainLogRpcs('bsc', { BSC_RPC_URL: 'https://my-node.example/bsc', BSC_RPC_LOG_CHUNK_BLOCKS: '500' });
    expect(rpcs.map((r) => [r.url, r.logChunkBlocks])).toEqual([
      ['https://my-node.example/bsc', 500],
      ['https://public-bsc.nownodes.io', 5_000],
      ['https://56.rpc.thirdweb.com', 1_000],
    ]);
  });

  it("does not take the registry default, repeated in the env, for an operator's own RPC", () => {
    // The Helm chart always sets BSC_RPC_URL, to the registry's own default.
    const rpcs = riskChainLogRpcs('bsc', { BSC_RPC_URL: 'https://rpc.sentio.xyz/bsc' });
    expect(rpcs.map((r) => [r.url, r.logChunkBlocks])).toEqual([
      ['https://public-bsc.nownodes.io', 5_000],
      ['https://rpc.sentio.xyz/bsc', 1_000],
      ['https://56.rpc.thirdweb.com', 1_000],
    ]);
    // Point reads keep the registry order either way.
    expect(riskChainRpcs('bsc', { BSC_RPC_URL: 'https://rpc.sentio.xyz/bsc' })[0]!.url).toBe('https://rpc.sentio.xyz/bsc');
  });

  it('drops a fallback that duplicates the primary and ignores a bad chunk override', () => {
    const rpcs = riskChainRpcs('bsc', {
      BSC_RPC_URL: 'https://public-bsc.nownodes.io',
      BSC_RPC_LOG_CHUNK_BLOCKS: 'lots',
    });
    expect(rpcs[0]).toEqual({ url: 'https://public-bsc.nownodes.io', logChunkBlocks: 1_000 });
    expect(rpcs.filter((r) => r.url === 'https://public-bsc.nownodes.io')).toHaveLength(1);
  });

  it('exposes the BscScan key only when set, and never for chains without an API', () => {
    expect(riskChainExplorerApiKey('bsc', {})).toBeUndefined();
    expect(riskChainExplorerApiKey('bsc', { BSCSCAN_API_KEY: '' })).toBeUndefined();
    expect(riskChainExplorerApiKey('bsc', { BSCSCAN_API_KEY: 'k' })).toBe('k');
    expect(riskChainExplorerApiKey('base', { BSCSCAN_API_KEY: 'k' })).toBeUndefined();
  });
});
