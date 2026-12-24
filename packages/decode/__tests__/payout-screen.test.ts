import { describe, expect, it } from 'vitest';
import { OFAC_SNAPSHOT } from '../src/ofac-snapshot.js';
import {
  SCREEN_LIMITS,
  batchesByHand,
  buildPayoutScreen,
  findLinks,
  parsePayoutList,
  renderPayoutCsv,
  renderPayoutScreen,
  traceWallets,
  type PayoutList,
  type ScreenFundingSource,
} from '../src/payout-screen.js';
import type { FirstFunding, Recipients } from '../src/seller-demand.js';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
const ZERO = a(0);

// An in-memory funding source: each map is "address -> its first funding" for one kind.
type Funding = { from: string; tx?: string; block?: number };
function source(opts: {
  native?: Record<string, Funding>;
  stable?: Record<string, Funding>;
  hubs?: string[];
  contracts?: string[];
  failing?: string[];
  /** Whether this address is a hub can't be looked up. */
  hubFailing?: string[];
  /** What it has paid out: how many addresses, or all of it; 2 addresses when not given. */
  paid?: Record<string, number | Recipients>;
  paidFailing?: string[];
  /** Transactions it has sent; 5 when not given. */
  sent?: Record<string, number>;
  /** Everyone a transaction paid. */
  inTx?: Record<string, string[]>;
}): ScreenFundingSource & { calls: string[] } {
  const calls: string[] = [];
  const funding = (f: Funding | undefined, to: string): FirstFunding | null =>
    f ? { from: f.from, hash: f.tx ?? `0x${to.slice(-8)}${f.from.slice(-8)}`, block: f.block ?? 1 } : null;
  return {
    calls,
    async firstFunding(kind, address) {
      calls.push(`${kind}:${address}`);
      if (opts.failing?.includes(address)) throw new Error('budget');
      return funding((kind === 'native' ? opts.native : opts.stable)?.[address], address);
    },
    async isHub(address) {
      calls.push(`hub:${address}`);
      if (opts.hubFailing?.includes(address)) throw new Error('budget');
      return (opts.hubs ?? []).includes(address);
    },
    async isContract(address) {
      calls.push(`code:${address}`);
      return (opts.contracts ?? []).includes(address);
    },
    async recipients(address) {
      calls.push(`paid:${address}`);
      if (opts.paidFailing?.includes(address)) throw new Error('budget');
      const paid = opts.paid?.[address] ?? 2;
      return typeof paid === 'number' ? { addresses: paid, more: false, days: null } : paid;
    },
    async sent(address) {
      calls.push(`sent:${address}`);
      return opts.sent?.[address] ?? 5;
    },
    async paidInTx(tx) {
      calls.push(`tx:${tx}`);
      const paid = opts.inTx?.[tx];
      if (!paid) throw new Error('no receipt');
      return paid;
    },
  };
}

const list = (entries: Array<[string, number | null]>): PayoutList => ({
  entries: entries.map(([address, amount]) => ({ address, amount })),
  invalid: [],
  duplicates: [],
});

async function screen(entries: Array<[string, number | null]>, src: ScreenFundingSource, maxHops?: number) {
  const l = list(entries);
  const trails = await traceWallets(l.entries.map((e) => e.address), src, { maxHops });
  return buildPayoutScreen({ chain: 'base', list: l, trails, byHand: await batchesByHand(trails, src), generatedAt: '2026-10-15T00:00:00.000Z', maxHops });
}

const nobodyTwice = (n: number, from = 1): Array<[string, number | null]> => Array.from({ length: n }, (_, i) => [a(from + i), null]);

describe('parsePayoutList', () => {
  it('reads the first address and the first number after it, skipping a header', () => {
    const csv = [
      'wallet,points,reward',
      `${a(1).toUpperCase().replace('0X', '0x')},12,100.5`,
      `"${a(2)}";;$7`,
      `note\t${a(3)}`,
      '',
      'not a wallet',
      `${a(1)},3,4`,
    ].join('\n');
    const parsed = parsePayoutList(csv);
    expect(parsed.entries).toEqual([
      { address: a(1), amount: 15 },
      { address: a(2), amount: 7 },
      { address: a(3), amount: null },
    ]);
    expect(parsed.invalid).toEqual(['not a wallet']);
    expect(parsed.duplicates).toEqual([a(1)]);
  });

  it('treats a first line with an address as data', () => {
    expect(parsePayoutList(`${a(9)}\n${a(8)}`).entries.map((e) => e.address)).toEqual([a(9), a(8)]);
  });
});

describe('payout screen grouping', () => {
  const F = a(0xf0);
  const HUB = a(0xb0);
  const DISPERSE = a(0xd0);

  it('groups wallets whose first stablecoin came from one wallet, with the funding transactions', async () => {
    const src = source({ stable: { [a(1)]: { from: F, tx: '0xt1' }, [a(2)]: { from: F, tx: '0xt2' }, [a(3)]: { from: F, tx: '0xt3' } } });
    const r = await screen([[a(1), 10], [a(2), 10], [a(3), 10], [a(4), 70]], src);
    expect(r.groups).toHaveLength(1);
    const [g] = r.groups;
    expect(g!.wallets).toEqual([a(1), a(2), a(3)]);
    expect(g!.links).toEqual([{ kind: 'shared_funder', funding: 'stable', via: F, wallets: [a(1), a(2), a(3)], txs: ['0xt1', '0xt2', '0xt3'], hops: 1 }]);
    expect(g!.amount).toBe(30);
    expect(g!.amount_share).toBe(0.3);
    expect(r.summary).toMatchObject({ groups: 1, grouped_wallets: 3, grouped_share: 0.75, largest_group: 3, amount_total: 100, grouped_amount: 30, grouped_amount_share: 0.3 });
  });

  it('does not group wallets funded by the same hub, contract or mint', async () => {
    const src = source({
      native: { [a(1)]: { from: HUB }, [a(2)]: { from: HUB } },
      stable: { [a(3)]: { from: DISPERSE, tx: '0xa' }, [a(4)]: { from: DISPERSE, tx: '0xb' }, [a(5)]: { from: ZERO }, [a(6)]: { from: ZERO } },
      hubs: [HUB],
      contracts: [DISPERSE],
    });
    const r = await screen([1, 2, 3, 4, 5, 6].map((n) => [a(n), null]), src);
    expect(r.groups).toEqual([]);
    expect(r.trail_stops).toMatchObject({ left_out: 4, mint: 2, no_funding: 6 });
    expect(r.summary.not_grouped.map((f) => [f.address, f.reason, f.wallets.length])).toEqual([[HUB, 'inflows', 2], [DISPERSE, 'contract', 2]]);
  });

  it('links wallets first funded in one transaction, naming the sender, even when it is a contract', async () => {
    const src = source({ stable: { [a(1)]: { from: DISPERSE, tx: '0xbatch' }, [a(2)]: { from: DISPERSE, tx: '0xbatch' } }, contracts: [DISPERSE] });
    const r = await screen([[a(1), null], [a(2), null]], src);
    expect(r.groups[0]!.links).toEqual([{ kind: 'same_tx', funding: 'stable', via: DISPERSE, wallets: [a(1), a(2)], txs: ['0xbatch'], hops: 1 }]);
    // Grouped through the batch, so there's nothing left to name.
    expect(r.summary.not_grouped).toEqual([]);
  });

  it('links a wallet funded by another listed wallet', async () => {
    const src = source({ native: { [a(2)]: { from: a(1), tx: '0xgas' } } });
    const r = await screen([[a(1), null], [a(2), null]], src);
    expect(r.groups[0]!.links).toEqual([{ kind: 'listed_funder', funding: 'native', via: a(1), wallets: [a(1), a(2)], txs: ['0xgas'], hops: 1 }]);
    expect(r.trail_stops.listed).toBe(1);
  });

  it('follows funders back up to the hop limit', async () => {
    const R = a(0xee);
    const src = source({
      stable: {
        [a(1)]: { from: a(0x11), tx: '0x1' },
        [a(0x11)]: { from: R, tx: '0x11' },
        [a(2)]: { from: a(0x22), tx: '0x2' },
        [a(0x22)]: { from: R, tx: '0x22' },
      },
    });
    const two = await screen([[a(1), null], [a(2), null]], src, 2);
    expect(two.groups[0]!.links).toEqual([{ kind: 'shared_funder', funding: 'stable', via: R, wallets: [a(1), a(2)], txs: ['0x1', '0x11', '0x2', '0x22'], hops: 2 }]);
    expect(two.method).toContain('up to 2 funders');
    const one = await screen([[a(1), null], [a(2), null]], src, 1);
    expect(one.groups).toEqual([]);
    expect(one.method).toContain('up to 1 funder.');
  });

  it("leaves out a farther funder that links exactly the wallets a nearer one does", async () => {
    const P = a(0x71);
    const G = a(0x72);
    const src = source({
      stable: { [a(1)]: { from: F }, [a(2)]: { from: F }, [F]: { from: P }, [a(3)]: { from: G }, [G]: { from: P } },
    });
    const r = await screen([[a(1), null], [a(2), null], [a(3), null]], src);
    expect(r.groups[0]!.links.map((l) => [l.via, l.wallets, l.hops])).toEqual([
      [F, [a(1), a(2)], 1],
      [P, [a(1), a(2), a(3)], 2],
    ]);
    const twoOnly = await screen([[a(1), null], [a(2), null]], src);
    expect(twoOnly.groups[0]!.links.map((l) => l.via)).toEqual([F]);
  });

  it('joins groups through shared members and notes when both kinds link them', async () => {
    const Q = a(0x51);
    const S = a(0x52);
    const src = source({
      native: { [a(1)]: { from: Q }, [a(2)]: { from: Q } },
      stable: { [a(2)]: { from: S }, [a(3)]: { from: S } },
    });
    const r = await screen([[a(1), null], [a(2), null], [a(3), null]], src);
    expect(r.groups).toHaveLength(1);
    expect(r.groups[0]!.wallets).toEqual([a(1), a(2), a(3)]);
    expect(r.groups[0]!.both_kinds).toBe(true);
  });

  it('ranks groups by amount, then by size', async () => {
    const X = a(0x61);
    const Y = a(0x62);
    const src = source({ stable: { [a(1)]: { from: X }, [a(2)]: { from: X }, [a(3)]: { from: X }, [a(4)]: { from: Y }, [a(5)]: { from: Y } } });
    const byAmount = await screen([[a(1), 1], [a(2), 1], [a(3), 1], [a(4), 50], [a(5), 50]], src);
    expect(byAmount.groups.map((g) => [g.rank, g.wallets.length])).toEqual([[1, 2], [2, 3]]);
    const bySize = await screen([[a(1), null], [a(2), null], [a(3), null], [a(4), null], [a(5), null]], src);
    expect(bySize.groups.map((g) => g.wallets.length)).toEqual([3, 2]);
  });

  it('reports wallets it could not trace or that have no visible funding', async () => {
    const src = source({ stable: { [a(2)]: { from: F } }, failing: [a(1)] });
    const r = await screen([[a(1), null], [a(2), null], [a(3), null]], src);
    expect(r.wallets).toMatchObject({ listed: 3, not_traced: 1, no_funding: 1 });
  });

  // The lookups can run out between finding a funder and learning that it is an exchange.
  it('makes no group on a funder it could not check', async () => {
    const src = source({ native: { [a(1)]: { from: HUB }, [a(2)]: { from: HUB } }, hubFailing: [HUB] });
    const r = await screen([[a(1), null], [a(2), null]], src);
    expect(r.groups).toEqual([]);
    expect(r.wallets.not_traced).toBe(2);
  });

  it('keeps a link to a funder it did check when a later lookup fails', async () => {
    const src = source({ native: { [a(1)]: { from: F }, [a(2)]: { from: F } }, failing: [F] });
    const r = await screen([[a(1), null], [a(2), null]], src);
    expect(r.groups.map((g) => g.wallets)).toEqual([[a(1), a(2)]]);
    expect(r.wallets.not_traced).toBe(2);
  });

  // A gas station or a payout wallet can pay half a list, and says nothing about who holds the wallets.
  describe('a funder that looks like a service', () => {
    const S = a(0x9a);
    const native = Object.fromEntries([1, 2, 3, 4].map((n) => [a(n), { from: S }]));
    const behind = (opts: Parameters<typeof source>[0]) => screen(nobodyTwice(4), source({ native, ...opts }));
    const busy = (addresses: number, days: number): Recipients => ({ addresses, more: true, days });

    it.each<[string, Parameters<typeof source>[0], string]>([
      ['made its newest 1,000 payments within 30 days, however few addresses it paid', { paid: { [S]: busy(40, 30) } }, 'fast'],
      ['has paid 500 addresses', { paid: { [S]: 500 } }, 'receivers'],
      ['has sent 10,000 transactions', { sent: { [S]: 10_000 } }, 'transactions'],
      ['takes in payments like an exchange', { hubs: [S] }, 'inflows'],
      ['is a contract', { contracts: [S] }, 'contract'],
    ])('links nobody and is named with the reason when it %s', async (_, opts, reason) => {
      const r = await behind(opts);
      expect(r.groups).toEqual([]);
      expect(r.trail_stops.left_out).toBe(4);
      expect(r.summary.not_grouped).toMatchObject([{ address: S, reason, wallets: [a(1), a(2), a(3), a(4)] }]);
      expect(r.summary.wide_funders).toEqual([]);
    });

    it('still links just below every limit', async () => {
      const r = await behind({ paid: { [S]: busy(499, 30.1) }, sent: { [S]: 9_999 } });
      expect(r.groups.map((g) => g.wallets.length)).toEqual([4]);
      expect(r.summary.not_grouped).toEqual([]);
    });

    it('says to check a funder that has paid 60 addresses or more', async () => {
      expect((await behind({ paid: { [S]: 60 } })).groups[0]!.check_funders).toEqual([{ address: S, paid: { addresses: 60, more: false, days: null } }]);
      expect((await behind({ paid: { [S]: 59 } })).groups[0]!.check_funders).toEqual([]);
    });
  });

  // A project's own payout must not tie its winners together, even when it pays them in one transaction.
  describe('a batch through a contract that pays everybody', () => {
    const batch = Object.fromEntries([1, 2, 3].map((n) => [a(n), { from: DISPERSE, tx: '0xbatch' }]));
    const busy = { contracts: [DISPERSE], paid: { [DISPERSE]: { addresses: 900, more: true, days: 2 } } };

    it('makes no group', async () => {
      const r = await screen(nobodyTwice(5), source({ stable: batch, ...busy, inTx: { '0xbatch': [a(1), a(2), a(3), a(0x777)] } }));
      expect(r.groups).toEqual([]);
      expect(r.summary.not_grouped).toMatchObject([{ address: DISPERSE, reason: 'fast', wallets: [a(1), a(2), a(3)] }]);
      expect(r.by_hand).toEqual([]);
    });

    it('is shown for a look by hand when it paid only listed wallets, or when we could not read it', async () => {
      // Wallet 4 was in the batch too, but had its first payment before that.
      const stable = { ...batch, [a(4)]: { from: F } };
      const all = await screen(nobodyTwice(5), source({ stable, ...busy, inTx: { '0xbatch': [a(1), a(2), a(3), a(4)] } }));
      expect(all.groups).toEqual([]);
      expect(all.by_hand).toEqual([{ tx: '0xbatch', from: DISPERSE, wallets: [a(1), a(2), a(3), a(4)], complete: true }]);
      const unread = await screen(nobodyTwice(5), source({ stable: batch, ...busy }));
      expect(unread.by_hand).toEqual([{ tx: '0xbatch', from: DISPERSE, wallets: [a(1), a(2), a(3)], complete: false }]);
    });

    it('reads no transaction when there is no such batch', async () => {
      const src = source({ stable: { [a(1)]: { from: DISPERSE, tx: '0x1' }, [a(2)]: { from: DISPERSE, tx: '0x2' }, [a(3)]: { from: F } }, ...busy });
      await screen(nobodyTwice(3), src);
      expect(src.calls.filter((c) => c.startsWith('tx:'))).toEqual([]);
    });
  });

  it('holds a listed wallet and a sender of one batch to the same rule', async () => {
    const listed = await screen([[a(1), null], [a(2), null]], source({ native: { [a(2)]: { from: a(1) } }, paid: { [a(1)]: 500 } }));
    expect(listed.groups).toEqual([]);
    const S = a(0x9b);
    const stable = { [a(1)]: { from: S, tx: '0xbatch' }, [a(2)]: { from: S, tx: '0xbatch' } };
    expect((await screen([[a(1), null], [a(2), null]], source({ stable, paid: { [S]: 500 } }))).groups).toEqual([]);
    // Nor on a sender we couldn't look at.
    const r = await screen([[a(1), null], [a(2), null]], source({ stable, paidFailing: [S] }));
    expect(r.groups).toEqual([]);
    expect(r.wallets.not_traced).toBe(2);
  });

  it('counts the addresses a funder has paid once, however many wallets lead to it', async () => {
    const src = source({ stable: { [a(1)]: { from: F }, [a(2)]: { from: F }, [a(3)]: { from: F } } });
    await screen([[a(1), null], [a(2), null], [a(3), null]], src);
    expect(src.calls.filter((c) => c === `paid:${F}`)).toHaveLength(1);
  });

  it('asks about a funder behind a tenth of the list, but at least 5 wallets, or 20 wallets', async () => {
    const OUT = a(0xf0000); // not on any of these lists
    const wide = async (size: number, tied: number) => {
      const stable = Object.fromEntries(Array.from({ length: tied }, (_, i) => [a(i + 1), { from: OUT }]));
      const r = await screen(Array.from({ length: size }, (_, i) => [a(i + 1), null]), source({ stable }));
      expect(r.groups[0]!.wallets).toHaveLength(tied);
      return r.summary.wide_funders.map((f) => [f.address, f.wallets.length]);
    };
    expect(await wide(20, 4)).toEqual([]);
    expect(await wide(20, 5)).toEqual([[OUT, 5]]);
    expect(await wide(100, 9)).toEqual([]);
    expect(await wide(100, 10)).toEqual([[OUT, 10]]);
    expect(await wide(1000, 19)).toEqual([]);
    expect(await wide(1000, 20)).toEqual([[OUT, 20]]);
  });

  it('names a listed wallet that pays like a service, with the wallets it funded', async () => {
    const r = await screen(nobodyTwice(3), source({ native: { [a(2)]: { from: a(1) } }, sent: { [a(1)]: 20_000 } }));
    expect(r.groups).toEqual([]);
    expect(r.summary.not_grouped).toMatchObject([{ address: a(1), reason: 'transactions', wallets: [a(1), a(2)] }]);
  });

  it('looks up a shared funder once', async () => {
    const src = source({ stable: { [a(1)]: { from: F }, [a(2)]: { from: F }, [a(3)]: { from: F } } });
    await screen([[a(1), null], [a(2), null], [a(3), null]], src);
    expect(src.calls.filter((c) => c === `hub:${F}`)).toHaveLength(1);
    expect(src.calls.filter((c) => c === `stable:${F}`)).toHaveLength(1);
  });

  it('flags listed wallets and funders on the OFAC list', async () => {
    const sanctioned = OFAC_SNAPSHOT.addresses[0]!;
    const src = source({ native: { [a(1)]: { from: sanctioned }, [a(2)]: { from: sanctioned } } });
    const r = await screen([[a(1), null], [a(2), null], [sanctioned, null]], src);
    expect(r.summary.sanctioned).toEqual([sanctioned]);
    expect(r.summary.sanctioned_funders).toEqual([{ address: sanctioned, wallets: [a(1), a(2)] }]);
  });

  it('never makes a one-wallet link', () => {
    const links = findLinks(new Map([[a(1), [{ kind: 'native', hops: [{ from: a(1), tx: '0x', block: 1 }], stop: 'cycle' }]]]));
    expect(links).toEqual([]);
  });
});

describe('renderPayoutScreen', () => {
  it('leads with the summary and links every wallet and transaction to the explorer', async () => {
    const F = a(0xf0);
    const src = source({ stable: { [a(1)]: { from: F, tx: '0xabc' }, [a(2)]: { from: F, tx: '0xdef' } } });
    const md = renderPayoutScreen(await screen([[a(1), 5], [a(2), 5], [a(3), 10]], src));
    expect(md.indexOf('## Summary')).toBeLessThan(md.indexOf('## Look at these first'));
    expect(md).toContain('**2 of 3 wallets (66.7%) fall into 1 group that share a funder.**');
    expect(md).toContain('Grouped wallets would receive 10 of 20 (50.0%).');
    // A copy of the list has a date, and only exact addresses are compared.
    expect(md).toContain(`OFAC: no listed wallet is on the sanctions list, in the copy we downloaded on ${OFAC_SNAPSHOT.fetched_at}. Only exact addresses count.`);
    expect(md).toContain(`(https://basescan.org/address/${F})`);
    expect(md).toContain('(https://basescan.org/tx/0xabc)');
    for (const l of SCREEN_LIMITS) expect(md).toContain(l);
  });

  it('dates the copy of the sanctions list when there is a hit, too', async () => {
    const sanctioned = OFAC_SNAPSHOT.addresses[0]!;
    const md = renderPayoutScreen(await screen([[a(1), null], [sanctioned, null]], source({})));
    expect(md).toContain('**OFAC: 1 listed wallet is on the sanctions list:**');
    expect(md).toContain(`We used the copy of the list from ${OFAC_SNAPSHOT.fetched_at}.`);
  });

  it('asks the question before anything else when one funder ties much of the list together', async () => {
    const F = a(0xf0);
    const stable = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [a(n), { from: F }]));
    const many = nobodyTwice(60);
    const asked = renderPayoutScreen(await screen(many.slice(0, 10), source({ stable })));
    const question = asked.indexOf('Is this your own wallet or a service? Tell us before you use this list.');
    expect(question).toBeGreaterThan(-1);
    expect(question).toBeLessThan(asked.indexOf('## Summary'));
    expect(asked).toContain(`(https://basescan.org/address/${F}) ties 5 of the 10 wallets together.`);
    expect(renderPayoutScreen(await screen(many, source({ stable })))).not.toContain('Is this your own wallet');
  });

  // One person with 600 wallets looks like a service to the rule, so the page must not lose them.
  it('names the funders it did not group on, each with the reason', async () => {
    const [S, T, U, K] = [a(0x9a), a(0x9b), a(0x9c), a(0x9d)];
    const native = Object.fromEntries([S, S, S, T, T, U, U, K].map((from, i) => [a(i + 1), { from }]));
    const md = renderPayoutScreen(await screen(nobodyTwice(8), source({ native, contracts: [U], sent: { [K]: 50_000 }, paid: { [S]: { addresses: 661, more: true, days: 44 }, [T]: { addresses: 90, more: true, days: 3 } } })));
    expect(md).toContain('The first funds we can see for 7 wallets lead to 3 funders we don\'t group on');
    expect(md).toContain(`(https://basescan.org/address/${S}) | It has paid at least 661 addresses. | 3 |`);
    expect(md).toContain(`(https://basescan.org/address/${T}) | It made its newest 1,000 payments within 30 days. | 2 |`);
    expect(md).toContain(`(https://basescan.org/address/${U}) | It is a contract. | 2 |`);
    // One wallet behind a service had nobody to be grouped with.
    expect(md).not.toContain(K);
    expect(md).toContain('Not in this table, but in payout-screen.json');
    expect(md.indexOf('## Not grouped')).toBeLessThan(md.indexOf('## Method'));
  });

  it('leaves out of that table an exchange behind wallets that are one group already', async () => {
    const [S, X] = [a(0x9a), a(0x9b)];
    const native = { [a(1)]: { from: S }, [a(2)]: { from: S }, [S]: { from: X }, [a(3)]: { from: X } };
    const together = await screen(nobodyTwice(2), source({ native, hubs: [X] }));
    expect(together.summary.not_grouped).toMatchObject([{ address: X, wallets: [a(1), a(2)] }]);
    expect(renderPayoutScreen(together)).not.toContain('## Not grouped');
    // A third wallet that isn't in the group could belong to it.
    expect(renderPayoutScreen(await screen(nobodyTwice(3), source({ native, hubs: [X] })))).toContain(`(https://basescan.org/address/${X}) | It took in 1,000 or more payments in 30 days. | 3 |`);
  });

  it('puts the note on a group whose funder has paid many others, above its links', async () => {
    const S = a(0x9a);
    const native = { [a(1)]: { from: S }, [a(2)]: { from: S } };
    const md = renderPayoutScreen(await screen(nobodyTwice(2), source({ native, paid: { [S]: 142 } })));
    const note = md.indexOf(`(https://basescan.org/address/${S}): **This wallet has paid 142 other addresses. Check that it isn't a service.**`);
    expect(note).toBeGreaterThan(md.indexOf('### Group 1'));
    expect(note).toBeLessThan(md.indexOf('Linked by:'));
    expect(md).toContain('| 1 | 2 | shared funder; **check the funder** |');
    expect(renderPayoutScreen(await screen(nobodyTwice(2), source({ native })))).not.toContain('Check that it');
  });

  it('gives a batch that paid only listed wallets its own line', async () => {
    const S = a(0x9a);
    const stable = { [a(1)]: { from: S, tx: '0xbatch' }, [a(2)]: { from: S, tx: '0xbatch' } };
    const md = renderPayoutScreen(await screen(nobodyTwice(3), source({ stable, contracts: [S], paid: { [S]: 800 }, inTx: { '0xbatch': [a(1), a(2)] } })));
    expect(md).toContain('One transaction of a busy sender paid only wallets on your list');
    expect(md.slice(md.indexOf('## Look at these by hand'))).toContain(`(https://basescan.org/tx/0xbatch), from [0x0000…009a](https://basescan.org/address/${S}): 2 wallets, and everyone it paid is on your list.`);
    expect(md).toContain('**0 of 3 wallets (0.0%) fall into 0 groups');
  });

  it('drops the amount column when the list has no amounts', async () => {
    const F = a(0xf0);
    const src = source({ stable: { [a(1)]: { from: F }, [a(2)]: { from: F } } });
    const md = renderPayoutScreen(await screen([[a(1), null], [a(2), null]], src));
    expect(md).toContain('| # | Wallets | Linked by |');
    expect(md).not.toContain('Grouped wallets would receive');
  });
});

describe('renderPayoutCsv', () => {
  const F = a(0xf0);
  const HUB = a(0xb0);

  /** The CSV as rows of [wallet, group, why]; quoted fields are read back. */
  async function csv(wallets: string[], src: ScreenFundingSource, maxHops?: number) {
    const l = list(wallets.map((w) => [w, null]));
    const trails = await traceWallets(wallets, src, { maxHops });
    const report = buildPayoutScreen({ chain: 'base', list: l, trails, byHand: await batchesByHand(trails, src), generatedAt: '2026-12-24T00:00:00.000Z', maxHops });
    const text = renderPayoutCsv(report, l, trails);
    expect(text.endsWith('\n')).toBe(true);
    const [head, ...lines] = text.trimEnd().split('\n');
    expect(head).toBe('wallet,group,why');
    return lines.map((line) => {
      const [, wallet, group, quoted, bare] = line.match(/^([^,]*),([^,]*),(?:"((?:[^"]|"")*)"|([^",]*))$/)!;
      return [wallet!, group!, (quoted ?? bare)!.replace(/""/g, '"')] as const;
    });
  }

  it('gives every wallet one line, in the order of the list', async () => {
    const src = source({ stable: { [a(3)]: { from: F, tx: '0xt3' }, [a(1)]: { from: F, tx: '0xt1' } }, native: { [a(2)]: { from: HUB } }, hubs: [HUB] });
    const rows = await csv([a(3), a(2), a(1), a(4)], src);
    expect(rows.map(([w, g]) => [w, g])).toEqual([[a(3), '1'], [a(2), 'no link found'], [a(1), '1'], [a(4), 'no link found']]);
    expect(rows[0]![2]).toBe(`first stablecoin payment of $1 or more came from ${F}, like that of 1 other wallet on the list: 0xt3`);
    expect(rows[1]![2]).toBe(`no link found to another wallet on the list; native coin (direct transfers only): stops at a wallet that took in 1,000 or more payments in 30 days, ${HUB}; stablecoin: none of $1 or more seen coming in`);
    expect(rows[3]![2]).toContain('native coin (direct transfers only): none seen coming in; stablecoin: none of $1 or more seen coming in');
  });

  it("names each kind of link from the wallet's side, with its own transactions", async () => {
    const [M, R] = [a(0x11), a(0xee)];
    const src = source({
      native: { [a(2)]: { from: a(1), tx: '0xgas' }, [a(5)]: { from: a(0xd0), tx: '0xbatch' }, [a(6)]: { from: a(0xd0), tx: '0xbatch' } },
      stable: { [a(3)]: { from: M, tx: '0x3' }, [M]: { from: R, tx: '0x33' }, [a(4)]: { from: R, tx: '0x4' } },
      contracts: [a(0xd0)],
    });
    const why = new Map((await csv([1, 2, 3, 4, 5, 6].map(a), src)).map(([w, , y]) => [w, y]));
    expect(why.get(a(1))).toBe('funded 1 other wallet on the list (native coin)');
    expect(why.get(a(2))).toBe(`first direct transfer of the native coin came from ${a(1)}, which is on the list too: 0xgas`);
    expect(why.get(a(3))).toBe(`first stablecoin payment of $1 or more goes back 2 steps to ${R}, like that of 1 other wallet on the list: 0x3 0x33`);
    expect(why.get(a(4))).toBe(`first stablecoin payment of $1 or more came from ${R}, like that of 1 other wallet on the list: 0x4`);
    expect(why.get(a(5))).toBe(`first direct transfer of the native coin came in one transaction with 1 other wallet on the list: 0xbatch, sent by ${a(0xd0)}`);
  });

  // "No link found" reads as clean, and these are not.
  it('says "not grouped", funder first, for wallets that lead to one funder we name', async () => {
    const S = a(0x9a);
    const native = { [a(1)]: { from: S }, [a(2)]: { from: S }, [a(3)]: { from: S } };
    const rows = await csv([a(1), a(2), a(3), a(4)], source({ native, stable: { [a(1)]: { from: S } }, paid: { [S]: 742 } }));
    expect(rows.map(([, g]) => g)).toEqual(['not grouped', 'not grouped', 'not grouped', 'no link found']);
    expect(rows[0]![2]).toBe(`leads to ${S}, which has paid 742 addresses, like 2 other wallets on the list (native coin and stablecoin)`);
    expect(rows[1]![2]).toBe(`leads to ${S}, which has paid 742 addresses, like 2 other wallets on the list (native coin); stablecoin: none of $1 or more seen coming in`);
    // Alone behind a service: nobody to be linked to.
    const [one] = await csv([a(1), a(4)], source({ native, paid: { [S]: 742 } }));
    expect(one!.slice(1)).toEqual(['no link found', `no link found to another wallet on the list; native coin (direct transfers only): stops at a wallet that has paid 742 addresses, ${S}; stablecoin: none of $1 or more seen coming in`]);
  });

  it('says so on the line of a listed wallet that pays like a service', async () => {
    const rows = await csv([a(1), a(2)], source({ native: { [a(2)]: { from: a(1) } }, sent: { [a(1)]: 20_000 } }));
    expect(rows.map(([, g]) => g)).toEqual(['not grouped', 'not grouped']);
    expect(rows[0]![2]).toContain('funded 1 other wallet on the list, but it has sent 10,000 or more transactions');
  });

  it('names the batch that paid only listed wallets', async () => {
    const S = a(0x9a);
    const stable = { [a(1)]: { from: S, tx: '0xbatch' }, [a(2)]: { from: S, tx: '0xbatch' } };
    const rows = await csv([a(1), a(2)], source({ stable, contracts: [S], paid: { [S]: 800 }, inTx: { '0xbatch': [a(1), a(2)] } }));
    expect(rows[0]![1]).toBe('not grouped');
    expect(rows[0]![2]).toContain('paid in one transaction with 1 other wallet on the list and nobody else: 0xbatch');
  });

  it('carries the note on the line of a grouped wallet', async () => {
    const S = a(0x9a);
    const rows = await csv([a(1), a(2)], source({ native: { [a(1)]: { from: S, tx: '0x1' }, [a(2)]: { from: S, tx: '0x2' } }, paid: { [S]: 142 } }));
    expect(rows[0]!.slice(1)).toEqual(['1', `first direct transfer of the native coin came from ${S}, like that of 1 other wallet on the list: 0x1; ${S} has paid 142 other addresses, so check that it isn't a service`]);
  });

  // The lookup shows direct transfers only. A wallet can have got its first coins inside a contract call long before.
  it('never calls a direct transfer the first funding, and gives "no link found" and "none" the same limit', async () => {
    const wallets = [a(1), a(2), a(3), a(4)];
    const src = source({ native: { [a(1)]: { from: F }, [a(2)]: { from: F }, [a(3)]: { from: a(0x33) } } });
    const rows = await csv(wallets, src);
    const md = renderPayoutScreen(await screen(wallets.map((w) => [w, null]), src));
    for (const text of [...rows.map((r) => r[2]), md]) expect(text).not.toMatch(/first (incoming )?native coin|first funding|first funds of/i);
    for (const [, group, why] of rows.slice(2)) {
      expect(group).toBe('no link found');
      expect(why).toContain('native coin (direct transfers only): ');
    }
    expect(md).toContain("arrived inside a contract call don't show up here, so a wallet can have been funded earlier");
    expect(md).toContain('1 have no direct transfer of the native coin and no stablecoin payment of $1 or more coming in');
  });

  // The one thing this file must never do: call a wallet unlinked that nobody looked at.
  it('says "not traced", never "no link found", when a lookup failed', async () => {
    const src = source({ stable: { [a(2)]: { from: F } }, failing: [a(1)] });
    const rows = await csv([a(1), a(2), a(3)], src);
    expect(rows.map(([w, g]) => [w, g])).toEqual([[a(1), 'not traced'], [a(2), 'no link found'], [a(3), 'no link found']]);
    // The others were looked at, but not against wallet 1.
    expect(rows[1]![2]).toContain('no link found to the wallets we could trace');
  });

  it('says "not traced" for every wallet the lookups never reached', async () => {
    const wallets = Array.from({ length: 40 }, (_, i) => a(i + 1));
    let left = 21;
    const inner = source({});
    const src: ScreenFundingSource = {
      ...inner,
      async firstFunding(kind, address) {
        if (left-- <= 0) throw new Error('Alchemy call cap reached');
        return inner.firstFunding(kind, address);
      },
    };
    const rows = await csv(wallets, src);
    expect(rows).toHaveLength(40);
    const asked = (w: string) => inner.calls.includes(`native:${w}`) && inner.calls.includes(`stable:${w}`);
    for (const [w, group] of rows) expect(group).toBe(asked(w) ? 'no link found' : 'not traced');
    expect(rows.filter(([, g]) => g === 'not traced').length).toBeGreaterThan(25);
  });

  it('says "not traced" for a wallet that has no trail at all', () => {
    const l = list([[a(1), null]]);
    const report = buildPayoutScreen({ chain: 'base', list: l, trails: new Map(), generatedAt: '2026-12-24T00:00:00.000Z' });
    expect(renderPayoutCsv(report, l, new Map())).toContain(`${a(1)},not traced,`);
  });

  it('keeps the group of a wallet whose other trail failed, and says so', async () => {
    const src = source({ native: { [a(1)]: { from: F }, [a(2)]: { from: F } }, failing: [F] });
    const rows = await csv([a(1), a(2)], src);
    expect(rows.map(([, g]) => g)).toEqual(['1', '1']);
    expect(rows[0]![2]).toContain('a lookup failed, so there may be more links');
  });
});
