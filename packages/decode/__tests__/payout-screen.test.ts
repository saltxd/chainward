import { describe, expect, it } from 'vitest';
import { OFAC_SNAPSHOT } from '../src/ofac-snapshot.js';
import {
  SCREEN_LIMITS,
  buildPayoutScreen,
  findLinks,
  parsePayoutList,
  renderPayoutCsv,
  renderPayoutScreen,
  traceWallets,
  type PayoutList,
  type ScreenFundingSource,
} from '../src/payout-screen.js';
import type { FirstFunding } from '../src/seller-demand.js';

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
  /** How many addresses it has paid; 2 when not given. */
  paid?: Record<string, number>;
  paidFailing?: string[];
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
      return { addresses: opts.paid?.[address] ?? 2, more: false };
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
  return buildPayoutScreen({ chain: 'base', list: l, trails, generatedAt: '2026-10-15T00:00:00.000Z', maxHops });
}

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
    expect(r.trail_stops).toMatchObject({ hub: 2, contract: 2, mint: 2, no_funding: 6 });
  });

  it('links wallets first funded in one transaction, naming the sender, even when it is a contract', async () => {
    const src = source({ stable: { [a(1)]: { from: DISPERSE, tx: '0xbatch' }, [a(2)]: { from: DISPERSE, tx: '0xbatch' } }, contracts: [DISPERSE] });
    const r = await screen([[a(1), null], [a(2), null]], src);
    expect(r.groups[0]!.links).toEqual([{ kind: 'same_tx', funding: 'stable', via: DISPERSE, wallets: [a(1), a(2)], txs: ['0xbatch'], hops: 1 }]);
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
  it('makes no group on a funder that has paid 60 or more addresses, and names it', async () => {
    const GAS = a(0x9a);
    const native = Object.fromEntries([1, 2, 3, 4].map((n) => [a(n), { from: GAS }]));
    const wallets: Array<[string, number | null]> = [1, 2, 3, 4].map((n) => [a(n), null]);
    const r = await screen(wallets, source({ native, paid: { [GAS]: 60 } }));
    expect(r.groups).toEqual([]);
    expect(r.trail_stops.service).toBe(4);
    expect(r.summary.services).toEqual([{ address: GAS, wallets: [a(1), a(2), a(3), a(4)], paid: { addresses: 60, more: false } }]);
    expect(r.summary.wide_funders).toEqual([]);
    const below = await screen(wallets, source({ native, paid: { [GAS]: 59 } }));
    expect(below.groups.map((g) => g.wallets.length)).toEqual([4]);
    expect(below.summary.services).toEqual([]);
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

  it('asks about a funder behind a tenth of the list or 20 wallets', async () => {
    const OUT = a(0xf0000); // not on any of these lists
    const wide = async (size: number, tied: number) => {
      const stable = Object.fromEntries(Array.from({ length: tied }, (_, i) => [a(i + 1), { from: OUT }]));
      const r = await screen(Array.from({ length: size }, (_, i) => [a(i + 1), null]), source({ stable }));
      expect(r.groups[0]!.wallets).toHaveLength(tied);
      return r.summary.wide_funders.map((f) => [f.address, f.wallets.length]);
    };
    expect(await wide(100, 9)).toEqual([]);
    expect(await wide(100, 10)).toEqual([[OUT, 10]]);
    expect(await wide(1000, 19)).toEqual([]);
    expect(await wide(1000, 20)).toEqual([[OUT, 20]]);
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
    const stable = { [a(1)]: { from: F }, [a(2)]: { from: F } };
    const many: Array<[string, number | null]> = Array.from({ length: 40 }, (_, i) => [a(i + 1), null]);
    const asked = renderPayoutScreen(await screen(many.slice(0, 10), source({ stable })));
    const question = asked.indexOf('Is this your own wallet or a service? Tell us before you use this list.');
    expect(question).toBeGreaterThan(-1);
    expect(question).toBeLessThan(asked.indexOf('## Summary'));
    expect(asked).toContain(`(https://basescan.org/address/${F}) ties 2 of the 10 wallets together.`);
    expect(renderPayoutScreen(await screen(many, source({ stable })))).not.toContain('Is this your own wallet');
  });

  // One person with 60 wallets looks like a service to the rule, so the page must not lose them.
  it('names the funders it did not group on, with how many addresses each has paid', async () => {
    const [S, T] = [a(0x9a), a(0x9b)];
    const native = { [a(1)]: { from: S }, [a(2)]: { from: S }, [a(3)]: { from: S }, [a(4)]: { from: T }, [a(5)]: { from: T } };
    const md = renderPayoutScreen(await screen([1, 2, 3, 4, 5].map((n) => [a(n), null]), source({ native, paid: { [S]: 67, [T]: 900 } })));
    expect(md).toContain('The first funds of 3 wallets lead to a wallet that has paid 60 or more addresses.');
    expect(md).toContain(`(https://basescan.org/address/${S}) | 67 | 3 |`);
    // Two wallets behind one service say nothing.
    expect(md).not.toContain(T);
    expect(md.indexOf('## Not grouped')).toBeLessThan(md.indexOf('## Method'));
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
    const report = buildPayoutScreen({ chain: 'base', list: l, trails, generatedAt: '2026-12-24T00:00:00.000Z', maxHops });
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
    expect(rows.map(([w, g]) => [w, g])).toEqual([[a(3), '1'], [a(2), 'no group'], [a(1), '1'], [a(4), 'no group']]);
    expect(rows[0]![2]).toBe(`first stablecoin payment of $1 or more came from ${F}, like that of 1 other wallet on the list: 0xt3`);
    expect(rows[1]![2]).toBe(`no link found to another wallet on the list; native coin: stops at an exchange or another busy wallet, ${HUB}; stablecoin: none of $1 or more seen coming in`);
    expect(rows[3]![2]).toContain('native coin: none seen coming in; stablecoin: none of $1 or more seen coming in');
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
    expect(why.get(a(2))).toBe(`first native coin came from ${a(1)}, which is on the list too: 0xgas`);
    expect(why.get(a(3))).toBe(`first stablecoin payment of $1 or more goes back 2 steps to ${R}, like that of 1 other wallet on the list: 0x3 0x33`);
    expect(why.get(a(4))).toBe(`first stablecoin payment of $1 or more came from ${R}, like that of 1 other wallet on the list: 0x4`);
    expect(why.get(a(5))).toBe(`first native coin came in one transaction with 1 other wallet on the list: 0xbatch, sent by ${a(0xd0)}`);
  });

  it('says that a trail ends at a wallet that has paid many addresses, and how many', async () => {
    const S = a(0x9a);
    const rows = await csv([a(1), a(2)], source({ native: { [a(1)]: { from: S }, [a(2)]: { from: S } }, paid: { [S]: 67 } }));
    expect(rows.map(([, g]) => g)).toEqual(['no group', 'no group']);
    expect(rows[0]![2]).toContain(`native coin: stops at a wallet that has paid 67 addresses, ${S}`);
  });

  // The one thing this file must never do: call a wallet unlinked that nobody looked at.
  it('says "not traced", never "no group", when a lookup failed', async () => {
    const src = source({ stable: { [a(2)]: { from: F } }, failing: [a(1)] });
    const rows = await csv([a(1), a(2), a(3)], src);
    expect(rows.map(([w, g]) => [w, g])).toEqual([[a(1), 'not traced'], [a(2), 'no group'], [a(3), 'no group']]);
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
    for (const [w, group] of rows) expect(group).toBe(asked(w) ? 'no group' : 'not traced');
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
