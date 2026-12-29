/**
 * What a buyer signs to claim a paid file. Every payment to the treasury is
 * public, so a transaction hash alone proves nothing about who sent it: the
 * wallet that paid signs this, and the API accepts the claim only from it.
 * The web page and the API build the same string from here.
 */
export function paidFileClaimMessage(slug: string, wallet: string): string {
  return [
    'ChainWard file download',
    '',
    'This wallet is paying, or has paid, for this file. Signing proves the payment is yours. It is free and moves no money.',
    '',
    `File: ${slug}`,
    `Wallet: ${wallet.toLowerCase()}`,
    'Site: chainward.ai',
  ].join('\n');
}
