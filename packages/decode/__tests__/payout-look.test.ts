import { describe, expect, it } from 'vitest';
import { getAddress } from 'viem';
import { OFAC_SNAPSHOT } from '../src/ofac-snapshot.js';
import { LOOK_MAX_WALLETS, lookAtList, parseLookList } from '../src/payout-look.js';
import { buildPayoutScreen, traceFirstFunders, traceWallets, type PayoutList, type ScreenFundingSource } from '../src/payout-screen.js';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
const tx = (n: number) => `0x${n.toString(16).padStart(64, '0')}`;

const listOf = (entries: Array<[string, number | null]>): PayoutList => ({
  entries: entries.map(([address, amount]) => ({ address, amount })),
  invalid: [],
  duplicates: [],
});

interface World {
  native?: Record<string, { from: string; tx?: string }>;
  stable?: Record<string, { from: string; tx?: string }>;
  contracts?: string[];
  /** How many addresses it has paid; 2 when not given. */
  paid?: Record<string, number>;
  failing?: string[];
}

function source(world: World): ScreenFundingSource & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    async firstFunding(kind, address) {
      asked.push(`${kind}:${address}`);
      if (world.failing?.includes(address)) throw new Error('budget');
      const f = world[kind]?.[address];
      return f ? { from: f.from, hash: f.tx ?? tx(Number(BigInt(address))), block: 1 } : null;
    },
    async isContract(address) {
      asked.push(`code:${address}`);
      return world.contracts?.includes(address) ?? false;
    },
    async sent(address) {
      asked.push(`sent:${address}`);
      return 5;
    },
    async recipients(address) {
      asked.push(`paid:${address}`);
      if (world.failing?.includes(address)) throw new Error('budget');
      return { addresses: world.paid?.[address] ?? 2, more: false, days: null };
    },
    async isHub(address) {
      asked.push(`hub:${address}`);
      return false;
    },
    async paidInTx() {
      throw new Error('not used by the quick look');
    },
  };
}

const look = (entries: Array<[string, number | null]>, world: World, chain: 'base' | 'bsc' = 'base') =>
  lookAtList({ chain, list: listOf(entries), source: source(world), generatedAt: '2026-12-30T00:00:00.000Z' });

const read = (text: string): PayoutList => {
  const r = parseLookList(text);
  if (!r.ok) throw new Error(r.message);
  return r.list;
};
const refused = (text: string): string => {
  const r = parseLookList(text);
  if (r.ok) throw new Error('expected the list to be refused');
  return r.message;
};

describe('reading a pasted list', () => {
  it('takes one wallet a line with its amount, however it is written, and nothing else from the line', () => {
    const { entries, invalid } = read(['Winner,Wallet,Reward', `alice@example.org, ${a(1)}, 100`, `2. ${a(2)} - $250.50`, `${a(3)}\t75 USDC`, a(4), 'and the rest next week'].join('\n'));
    expect(entries).toEqual([
      { address: a(1), amount: 100 },
      { address: a(2), amount: 250.5 },
      { address: a(3), amount: 75 },
      { address: a(4), amount: null },
    ]);
    // The header is skipped; the last line is counted, without its text.
    expect(invalid).toEqual(['-']);
  });

  it('adds up a wallet that is listed twice', () => {
    expect(read(`${a(1)},5\n${a(2)},1\n${a(1)},7`)).toMatchObject({ entries: [{ address: a(1), amount: 12 }, { address: a(2), amount: 1 }], duplicates: [a(1)] });
  });

  // An assistant copies an address character by character. The checksum shows a slip.
  it('names an address with a wrong checksum, a missing or an extra character', () => {
    const good = getAddress('0x4baadba26c3c0bdef9e8faf173925d463aa53bb2');
    const swapped = good.replace('4B', '4b').replace('4b', '4c');
    expect(read(`${good}\n${good.toLowerCase().replace('4b', '5b')}`).entries).toHaveLength(2);
    expect(refused(`${swapped}\n${a(2)}`)).toMatch(new RegExp(`^One address was copied wrong .*${swapped}`));
    const msg = refused(`${good.slice(0, -1)}\n${good}0\n${a(2)}`);
    expect(msg).toMatch(/^2 addresses were copied wrong/);
    expect(msg).toContain(good.slice(0, -1));
  });

  it('refuses what it would have to guess at', () => {
    expect(refused(`${a(1)}, ${a(2)}, ${a(3)}`)).toMatch(/Line 1 has 3 addresses\. Put one wallet on each line/);
    for (const amount of ['1,250.00', '1.250,00', '2.5k', '3M USDC']) {
      expect(refused(`${a(1)},5\n${a(2)}, ${amount}`)).toMatch(/Line 2: write the amount as one plain number/);
    }
    expect(refused(a(1))).toMatch(/only one wallet/);
    expect(refused('nothing here')).toMatch(/no 0x address/);
    // A Solana list, say: it isn't enough to hear that nothing is on it.
    expect(refused('7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU, 5\n9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM, 5')).toMatch(/no 0x address.*Base or BNB Chain/);
  });

  it('sends a list that is too long to us instead', () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => a(i + 1)).join('\n');
    expect(read(lines(LOOK_MAX_WALLETS)).entries).toHaveLength(LOOK_MAX_WALLETS);
    const msg = refused(lines(LOOK_MAX_WALLETS + 1));
    expect(msg).toMatch(/has 101 wallets.*up to 100/);
    expect(msg).toContain('https://chainward.ai/#ask');
  });
});

describe('first funders only', () => {
  // A small, repeatable stream of numbers from 0 to 1.
  const numbers = (seed: number) => () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed / 2_147_483_648;
  };

  it('finds the groups the screen finds one funder back, on 300 made-up lists', async () => {
    let groups = 0;
    let saved = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const next = numbers(seed);
      const pick = (n: number) => Math.floor(next() * n);
      const size = 2 + pick(14);
      const listed = Array.from({ length: size }, (_, i) => a(i + 1));
      const funders = [...Array.from({ length: 6 }, (_, i) => a(0xf0 + i)), ...listed, a(0)];
      const world: World = { native: {}, stable: {}, contracts: [a(0xf0)], paid: { [a(0xf1)]: 700, [a(0xf2)]: 80 }, failing: next() < 0.2 ? [a(0xf3), listed[0]!] : [] };
      for (const w of listed) {
        // Few transactions, so that some are shared.
        if (next() < 0.8) world.native![w] = { from: funders[pick(funders.length)]!, tx: tx(0x100 + pick(40)) };
        if (next() < 0.8) world.stable![w] = { from: funders[pick(funders.length)]!, tx: tx(0x200 + pick(40)) };
      }
      const list = listOf(listed.map((w) => [w, pick(100)]));
      const [full, quick] = [source(world), source(world)];
      const report = (trails: Awaited<ReturnType<typeof traceWallets>>) => buildPayoutScreen({ chain: 'base', list, trails, generatedAt: '', maxHops: 1 });
      const want = report(await traceWallets(listed, full, { maxHops: 1 }));
      const got = report(await traceFirstFunders(listed, quick));
      expect(got.groups, `list ${seed}`).toEqual(want.groups);
      expect(got.summary.wide_funders, `list ${seed}`).toEqual(want.summary.wide_funders);
      expect(quick.asked.length).toBeLessThanOrEqual(full.asked.length);
      groups += want.groups.length;
      saved += full.asked.length - quick.asked.length;
    }
    // The lists have to hold something to find.
    expect(groups).toBeGreaterThan(200);
    expect(saved).toBeGreaterThan(500);
  });

  it('asks nothing about a funder that is behind one wallet', async () => {
    const src = source({ native: { [a(1)]: { from: a(0xf0) }, [a(2)]: { from: a(0xf1) }, [a(3)]: { from: a(0xf1) } } });
    await traceFirstFunders([a(1), a(2), a(3)], src);
    expect(src.asked.filter((q) => q.endsWith(a(0xf0)))).toEqual([]);
    expect(src.asked.filter((q) => q === `paid:${a(0xf1)}`)).toHaveLength(1);
  });
});

describe('the answer', () => {
  const F = a(0xf0);
  const from = (f: string, ...wallets: number[]) => Object.fromEntries(wallets.map((n) => [a(n), { from: f, tx: tx(n) }]));
  const entries = (n: number, amount: number | null = null): Array<[string, number | null]> => Array.from({ length: n }, (_, i) => [a(i + 1), amount]);

  it('says how many look linked, what they would get, and why, with the transactions', async () => {
    const r = await look(entries(40, 10), { native: from(F, 1, 2, 3) });
    expect(r.result).toBe('3 of the 40 wallets look linked, in one group. They would get 30 of the 400 on the list (7.5%).');
    expect(r.clearest_groups).toEqual([
      {
        wallet_count: 3,
        wallets: [a(1), a(2), a(3)],
        amount: 30,
        why: [`All 3 got the first ETH sent to them directly from the same wallet, ${F}.`],
        transactions: [1, 2, 3].map((n) => `https://basescan.org/tx/${tx(n)}`),
      },
    ]);
    expect(r.ask_first).toBeUndefined();
    expect(r.groups_not_shown).toBeUndefined();
    expect(r.how_to_read_it.join(' ')).toMatch(/a sign, not proof/);
    expect(r.next_step).toContain('https://chainward.ai/#ask');
  });

  it('words the other two links, and names the coins of BNB Chain', async () => {
    const r = await look(entries(40), { native: from(a(1), 2, 3), stable: { [a(8)]: { from: a(0xf1), tx: tx(9) }, [a(9)]: { from: a(0xf1), tx: tx(9) } } }, 'bsc');
    const why = r.clearest_groups!.flatMap((g) => g.why);
    expect(why).toContain(`${a(1)}, which is on the list itself, sent the first BNB that 2 others of them got.`);
    expect(why).toContain(`Both got their first USDT or USDC payment of $1 or more in the same transaction, sent by ${a(0xf1)}.`);
    expect(r.clearest_groups!.flatMap((g) => g.transactions)[0]).toMatch(/^https:\/\/bscscan\.com\/tx\/0x/);
    expect(r.chain).toBe('BNB Chain');
  });

  it('only counts the groups after the third', async () => {
    const r = await look(entries(60), { native: { ...from(a(0xf1), 1, 2, 3, 4), ...from(a(0xf2), 5, 6, 7), ...from(a(0xf3), 8, 9), ...from(a(0xf4), 10, 11), ...from(a(0xf5), 12, 13) } });
    expect(r.result).toBe('13 of the 60 wallets look linked, in 5 groups. The largest has 4.');
    expect(r.clearest_groups).toHaveLength(3);
    expect(r.groups_not_shown).toMatch(/^2 more groups were found/);
    const text = JSON.stringify(r);
    for (const hidden of [a(10), a(11), a(12), a(13), a(0xf4), a(0xf5)]) expect(text).not.toContain(hidden);
  });

  it('names ten wallets and six transactions of a large group', async () => {
    const many = Array.from({ length: 19 }, (_, i) => i + 1);
    const [g] = (await look(entries(100), { native: from(F, ...many) })).clearest_groups!;
    expect(g!.wallet_count).toBe(19);
    expect(g!.wallets).toHaveLength(10);
    expect(g!.transactions).toHaveLength(6);
  });

  it('asks whose wallet it is when one sender stands behind much of the list, before anybody uses the number', async () => {
    const r = await look(entries(12), { stable: from(F, 1, 2, 3, 4, 5, 6) });
    expect(r.ask_first).toEqual([`${F} stands behind 6 of the 12 wallets. Is it the project's own wallet, or a service it uses? Then that group means nothing.`]);
    expect(r.result).toMatch(/Read ask_first before you use that number\.$/);
  });

  it('says to check a funder that has paid many addresses', async () => {
    const r = await look(entries(40), { stable: from(F, 1, 2), paid: { [F]: 80 } });
    expect(r.clearest_groups![0]!.check_first).toEqual([`${F} has paid 80 different addresses. Make sure it isn't a service before you use this group.`]);
  });

  it('never calls a list without links clean', async () => {
    const r = await look(entries(5), { native: from(F, 1) });
    expect(r.result).toMatch(/^No links found among the 5 wallets in this quick look\. That isn't an all-clear/);
    expect(r.clearest_groups).toBeUndefined();
  });

  it('tells apart the wallets that share a service, that got nothing, and that could not be read', async () => {
    const HUB = a(0xb0);
    const list = { ...listOf(entries(8)), duplicates: [a(1)], invalid: ['-', '-'] };
    const src = source({ stable: from(HUB, 1, 2, 3), native: from(F, 4, 5), paid: { [HUB]: 900 }, failing: [a(8)] });
    const r = await lookAtList({ chain: 'base', list, source: src, generatedAt: '' });
    expect(r.result).toMatch(/^2 of the 8 wallets/);
    expect(r.notes).toEqual([
      "3 wallets got their first money from a sender that pays many strangers too, such as an exchange, a service or a contract. That links nobody, so they aren't counted as linked.",
      `2 wallets never got ETH sent directly or a USDC payment of $1 or more: ${a(6)}, ${a(7)}. Check that the addresses are right and on Base.`,
      `1 wallet couldn't be read to the end, so a link may be missing: ${a(8)}.`,
      '1 wallet is on the list more than once. The amounts were added up.',
      '2 lines had no wallet address and were skipped.',
    ]);
  });

  it('names a listed wallet, and a first funder, on the sanctions list', async () => {
    const [bad, badFunder] = OFAC_SNAPSHOT.addresses.filter((x) => x.startsWith('0x')).map((x) => x.toLowerCase());
    const clean = await look(entries(3), {});
    expect(clean.sanctions).toMatch(/^None of the wallets is on our copy of the US sanctions list from \d{4}-\d{2}-\d{2}\./);
    const r = await look([[bad!, null], ...entries(3)], { native: { [a(1)]: { from: badFunder! } } });
    expect(r.sanctions).toContain(`${bad} is on our copy of the US sanctions list`);
    expect(r.sanctions).toContain(`${badFunder}, which sent the first money to ${a(1)}, is on our copy`);
  });

  it('gives no answer when nothing could be read', async () => {
    await expect(look(entries(3), { failing: [a(1), a(2), a(3)] })).rejects.toThrow(/no wallet could be read/);
  });
});
