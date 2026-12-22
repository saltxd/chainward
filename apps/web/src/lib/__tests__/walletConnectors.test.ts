import { describe, expect, it } from 'vitest';
import { metaMaskWithoutQr, walletsFor } from '../walletConnectors';

const ids = (projectId?: string) =>
  walletsFor(projectId).map((create) => create({ projectId: projectId ?? 'none', appName: 'ChainWard' }).id);

// Production ran without a WalletConnect ID, so its button and MetaMask's QR code opened a code that never loaded.
describe('wallet picker', () => {
  it('offers WalletConnect only with a project ID', () => {
    expect(ids()).toEqual(['metaMask', 'coinbase']);
    expect(ids('a'.repeat(32))).toEqual(['metaMask', 'coinbase', 'walletConnect']);
  });

  it('keeps MetaMask but drops the QR code that needs the ID', () => {
    const wallet = metaMaskWithoutQr({ projectId: 'none', appName: 'ChainWard' });
    expect(wallet.qrCode).toBeUndefined();
    expect(wallet.installed).toBe(false);
    expect(wallet.extension).toBeDefined();
  });
});
