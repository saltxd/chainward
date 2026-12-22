import { http } from 'wagmi';
import { base, mainnet } from 'wagmi/chains';
import { connectorsForWallets, type WalletList } from '@rainbow-me/rainbowkit';
import { coinbaseWallet, injectedWallet, metaMaskWallet, walletConnectWallet } from '@rainbow-me/rainbowkit/wallets';

type CreateWallet = WalletList[number]['wallets'][number];

/** Set at build time. WalletConnect's relay refuses every connection without a real one. */
const projectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID;

/**
 * MetaMask's own extension and phone app connect without a project ID. Its QR code on a
 * computer goes through WalletConnect, so without an ID that way in is left out and the
 * picker offers the extension instead of a code that never loads.
 */
export const metaMaskWithoutQr: CreateWallet = (options) => {
  const wallet = metaMaskWallet(options);
  if (!wallet.qrCode) return wallet;
  return { ...wallet, installed: false, qrCode: undefined, createConnector: injectedWallet().createConnector };
};

/** Only the wallets that can connect with this build. */
export function walletsFor(id: string | undefined): CreateWallet[] {
  return id ? [metaMaskWallet, coinbaseWallet, walletConnectWallet] : [metaMaskWithoutQr, coinbaseWallet];
}

/** The wallets, chains and transports every wagmi config in the app shares. */
export const walletConnectors = connectorsForWallets(
  [{ groupName: 'Popular', wallets: walletsFor(projectId) }],
  // RainbowKit insists on a non-empty ID even when no wallet uses it.
  { appName: 'ChainWard', projectId: projectId || 'none' },
);

export const walletChains = [base, mainnet] as const;

export const walletTransports = {
  [base.id]: http(),
  [mainnet.id]: http(),
};
