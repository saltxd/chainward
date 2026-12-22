/**
 * The wallets behind the home page's ring: every wallet of the TermiX decode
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

/** Per wallet: x, y in the open crowd (0 to 1), then angle and offset in the ring. */
export const STRIDE = 4;

/** Lays the wallets out twice: scattered like a healthy crowd, and in the ring. */
export function layoutField(field: WalletField, seed = 20261221): Float32Array {
  const rnd = seeded(seed);
  const out = new Float32Array(field.count * STRIDE);
  let circle = 0;
  for (let i = 0; i < field.count; i++) {
    const at = i * STRIDE;
    out[at] = -0.04 + rnd() * 1.08;
    out[at + 1] = -0.04 + rnd() * 1.08;
    if (field.groups[i] === CIRCLES) {
      // The golden angle spreads neighbours all the way around the ring.
      out[at + 2] = (circle++ * 2.399963) % (Math.PI * 2);
      out[at + 3] = (rnd() + rnd() + rnd() - 1.5) / 1.5;
    } else {
      // The others gather in a small round group (even disc).
      out[at + 2] = rnd() * Math.PI * 2;
      out[at + 3] = Math.sqrt(rnd());
    }
  }
  return out;
}
