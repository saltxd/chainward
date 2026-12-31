/**
 * The wallets of the home page's picture: every wallet of the TermiX decode
 * (deliverables/termix-on-chain), with its group and a sample of its jobs.
 * Built by scripts/story/build-wallet-field.py. Where a point sits is made up;
 * how many there are, which group each is in and who hired whom are the data.
 */

export const CIRCLES = 0; // hires and gets hired in circles (18,862)
export const ORDINARY = 1; // looks like ordinary use (488)
export const BETWEEN = 2; // neither pattern in full (550)

export interface WalletField {
  count: number;
  groups: Uint8Array;
  /** 0 to 15, from the number of jobs. */
  sizes: Uint8Array;
  /** Pairs of wallet indexes: buyer, seller. */
  trades: Uint16Array;
}

export function parseField(buf: ArrayBuffer): WalletField {
  const head = new DataView(buf);
  const count = head.getUint32(0, true);
  const trades = head.getUint32(4, true);
  if (buf.byteLength !== 8 + count * 2 + trades * 4) throw new Error('wallet field: wrong size');
  const packed = new Uint8Array(buf, 8, count);
  return {
    count,
    groups: packed.map((b) => b & 3),
    sizes: packed.map((b) => b >> 4),
    trades: new Uint16Array(buf.slice(8 + count * 2)),
  };
}

/** A small seeded PRNG (mulberry32): the same picture on every visit. */
export function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
