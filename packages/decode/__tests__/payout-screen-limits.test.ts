import { describe, expect, it } from 'vitest';
import { buildPayoutScreen, traceWallets, type ScreenFundingSource } from '../src/payout-screen.js';

// Why the limits are what they are, on one made-up list of 500 wallets: every address,
// size and speed here is invented to show each case once, not measured.

interface Funder {
  /** One owner funded all its wallets; else they belong to strangers. */
  owner: boolean;
  wallets: number;
  /** Different addresses among its newest 1,000 payments, and how many days those took (null: it made fewer). */
  addresses: number;
  days: number | null;
  sent: number;
}

const FUNDERS: Record<string, Funder> = {
  'owner, 30 addresses': { owner: true, wallets: 6, addresses: 30, days: null, sent: 90 },
  'owner, 142 addresses': { owner: true, wallets: 15, addresses: 142, days: null, sent: 600 },
  'owner, 400 addresses': { owner: true, wallets: 40, addresses: 400, days: 45, sent: 5_000 },
  'owner, 650 addresses': { owner: true, wallets: 10, addresses: 650, days: 60, sent: 2_000 },
  'gas station': { owner: false, wallets: 60, addresses: 380, days: 2, sent: 60_000 },
  'exchange wallet': { owner: false, wallets: 45, addresses: 900, days: 1, sent: 90_000 },
  'payout wallet, pays the same wallets again': { owner: false, wallets: 30, addresses: 140, days: 9, sent: 4_000 },
  'small payout wallet': { owner: false, wallets: 12, addresses: 75, days: 20, sent: 3_000 },
  'old service, many transactions': { owner: false, wallets: 15, addresses: 220, days: 50, sent: 12_000 },
  'slow service, many addresses': { owner: false, wallets: 10, addresses: 700, days: 60, sent: 3_000 },
  'slow small service': { owner: false, wallets: 8, addresses: 90, days: null, sent: 300 },
  'tiny service': { owner: false, wallets: 4, addresses: 45, days: null, sent: 100 },
};
const LISTED = 500;

const wallet = (n: number) => `0x${(n + 1).toString(16).padStart(40, '0')}`;
const funderAddress = (n: number) => `0x${(n + 0xf00000).toString(16).padStart(40, '0')}`;

/** Each listed wallet's funder; wallets after the ones above have a funder of their own. */
const names = Object.entries(FUNDERS).flatMap(([name, f]) => Array.from({ length: f.wallets }, () => name));
const funders = Object.keys(FUNDERS);
const funderOf = new Map(Array.from({ length: LISTED }, (_, i) => [wallet(i), funderAddress(i < names.length ? funders.indexOf(names[i]!) : 1000 + i)]));
const nameOf = new Map(names.map((name, i) => [wallet(i), name]));

/** `seen` changes what the lookups report, to run the same code under another rule. */
async function grouped(seen: (f: Funder) => Funder) {
  const facts = new Map(funders.map((name, i) => [funderAddress(i), seen(FUNDERS[name]!)]));
  const source: ScreenFundingSource = {
    firstFunding: async (kind, address) => {
      const from = kind === 'native' ? funderOf.get(address) : undefined;
      return from ? { from, hash: `0x${address.slice(-6)}`, block: 1 } : null;
    },
    isContract: async () => false,
    sent: async (address) => facts.get(address)?.sent ?? 5,
    recipients: async (address) => {
      const f = facts.get(address);
      return { addresses: f?.addresses ?? 1, more: false, days: f?.days ?? null };
    },
    isHub: async () => false,
    paidInTx: async () => [],
  };
  const entries = [...funderOf.keys()].map((address) => ({ address, amount: null }));
  const trails = await traceWallets(entries.map((e) => e.address), source);
  const r = buildPayoutScreen({ chain: 'base', list: { entries, invalid: [], duplicates: [] }, trails, generatedAt: '2026-12-24T00:00:00.000Z' });
  const count = (groups: typeof r.groups, owner: boolean) => groups.flatMap((g) => g.wallets).filter((w) => FUNDERS[nameOf.get(w)!]!.owner === owner).length;
  return {
    ownerGroups: r.groups.filter((g) => FUNDERS[nameOf.get(g.wallets[0]!)!]!.owner).length,
    ownerWallets: count(r.groups, true),
    strangers: count(r.groups, false),
    strangersWithNote: count(r.groups.filter((g) => g.check_funders.length > 0), false),
  };
}

describe('the limits, on a made-up list of 500 wallets', () => {
  const atMost = (n: number, max: number) => Math.min(n, max);

  it('keeps an owner of 400 wallets together and ties few strangers', async () => {
    // 4 owners with 71 wallets, 184 strangers behind 8 services, 245 wallets with a funder of their own.
    expect(await grouped((f) => f)).toEqual({ ownerGroups: 3, ownerWallets: 61, strangers: 12, strangersWithNote: 8 });
  });

  it('would tie strangers at 500 addresses without the speed stop and the lower transaction limit', async () => {
    expect(await grouped((f) => ({ ...f, days: null, sent: 5 }))).toMatchObject({ ownerGroups: 3, ownerWallets: 61, strangers: 129 });
  });

  it('would lose most owners at 60 addresses', async () => {
    expect(await grouped((f) => ({ ...f, days: null, sent: 5, addresses: f.addresses >= 60 ? 500 : f.addresses }))).toMatchObject({ ownerGroups: 1, ownerWallets: 6, strangers: 4 });
  });

  it('would tie every stranger behind a service without any of the limits', async () => {
    expect(await grouped((f) => ({ ...f, days: null, sent: 5, addresses: atMost(f.addresses, 59) }))).toMatchObject({ ownerGroups: 4, ownerWallets: 71, strangers: 184 });
  });
});
