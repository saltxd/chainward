import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { everyToken } from '@/components/evidence/everyToken';
import { spotsOf } from '@/components/evidence/spots';
import { count, wholeDollars } from '@/lib/money';
import { getCase } from '..';
import { anthropicToken } from '../anthropic-token-220k-pool';
import { confidenceOf } from '../confidence';
import { onePot } from '../one-pot-22-billion';
import data from '../one-pot-22-billion.data.json';
import cards from '../one-pot-22-billion.tokens.json';

const root = join(process.cwd(), '../..');
const decode = readFileSync(join(root, 'deliverables/one-pot-22-billion/decode.md'), 'utf8').replace(/\*\*/g, '');
const [head, ...lines] = readFileSync(join(process.cwd(), 'public/decodes/one-pot-22-billion/tokens.csv'), 'utf8').trim().split(/\r?\n/);
const list = lines.map((line) => Object.fromEntries(line.split(',').map((x, i) => [head!.split(',')[i], x])));
const { beads, totals, wallets } = data;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const cents = (usd: string) => Math.round(Number(usd) * 100);
const number = (text: string) => Number(text.replace(/[$,]/g, ''));
const addresses = (text: string) => [...new Set(text.match(/0x[0-9a-f]{40}(?![0-9a-f])/g) ?? [])];
/** The rows of the one table that has this heading. */
const table = (heading: string) => decode.split(heading)[1]!.split('\n\n')[0]!.split('\n').slice(2).map((row) => row.split('|').slice(1, -1).map((cell) => cell.trim()));
const moves = () => table('| UTC | To | Amount |');
// What the page shows in place of one name.
const ACTRESS = '(name of an actress)';
const [GIVEN, SMALL, OUTSIDERS, PAID, ENGLISH] = [6, 8, 9, 10, 11];
const example = cards.findIndex((row) => row[0] === onePot.seen.token.address);

describe('one pot, 902 tokens', () => {
  // review/final/facts.json of the research, which two separate counts agree on.
  it('has the sums that were counted twice', () => {
    expect(totals).toMatchObject({ tokens: 902, trades: 1_919_862, usd: 22_618_917_469, famous: 749, famousUsd: 19_748_106_004, days: 252, ofDays: 256, atWork: 170_000, outsiders: 30_323 });
    expect(wallets).toEqual({ money: 18, trading: 23 });
  });

  it('has the same tokens and the same dollars in the drawing, the cards and the list', () => {
    expect([beads.length, cards.length, list.length]).toEqual([totals.tokens, totals.tokens, totals.tokens]);
    const other = list.filter((row, i) => {
      const [bead, card] = [beads[i]!, cards[i]!];
      const same = row.name === bead.name && row.token === card[0] && row.first_trade_utc === bead.at && row.last_trade_utc === card[1] && Number(row.trades) === card[2] && Number(row.largest_trade_usd) === card[3];
      return !same || (row.famous_name === 'yes') !== bead.famous || Math.abs(Number(row.usd_traded) - bead.usd) > 0.5;
    });
    expect(other).toEqual([]);
    expect(Math.round(sum(list.map((row) => cents(row.usd_traded!))) / 100)).toBe(totals.usd);
    expect(sum(list.map((row) => Number(row.trades)))).toBe(totals.trades);
    expect(new Set(list.map((row) => row.token)).size).toBe(totals.tokens);
    const famous = list.filter((row) => row.famous_name === 'yes');
    expect([famous.length, Math.round(sum(famous.map((row) => cents(row.usd_traded!))) / 100)]).toEqual([totals.famous, totals.famousUsd]);
    for (const row of list) expect([row.usd_traded, row.largest_trade_usd]).toEqual([expect.stringMatching(/^\d+\.\d\d$/), expect.stringMatching(/^\d+\.\d\d$/)]);
  });

  it('has them in the order of their first trade, each in its period', () => {
    const starts = list.map((row) => row.first_trade_utc!);
    expect(starts).toEqual([...starts].sort());
    expect([starts[0]!.slice(0, 10), starts.at(-1)!.slice(0, 10)]).toEqual(['2026-04-20', '2026-12-31']);
    const periods = list.map((row) => row.period_of_first_trade!);
    const each = [...new Set(periods)].map((p) => [p, periods.filter((x) => x === p).length]);
    expect(each).toEqual([['Apr 20 to Jun 12', 457], ['Jun 12 to Jul 27', 98], ['since Jul 27', 347]]);
  });

  it('says in English what a name in another script says, and repeats no phrase about the actress', () => {
    const foreign = (name: string) => [...name].some((c) => c !== '…' && c.codePointAt(0)! > 0x24f);
    const unread = beads.filter((b, i) => foreign(b.name) && !cards[i]![ENGLISH]).map((b) => b.name);
    expect(unread).toEqual([]);
    const rows = cards.filter((_, i) => beads[i]!.name === ACTRESS);
    expect(rows).toHaveLength(15);
    expect(new Set(rows.map((row) => row[ENGLISH]))).toEqual(new Set([null]));
    expect(list.filter((row) => row.name === ACTRESS)).toHaveLength(15);
  });

  it('agrees with the article', () => {
    for (const words of [wholeDollars(totals.usd), `${totals.tokens} tokens`, count(totals.trades), `${totals.famous} of the ${totals.tokens}`, `about $${count(totals.atWork)}`]) expect(decode, words).toContain(words);
    const { got, node } = onePot.strand.last;
    expect(decode).toContain(`/tx/${got.tx}`);
    expect(moves().at(-1)![1]).toContain(node.address);
    expect(moves()[0]![1]).toContain(onePot.strand.first.node.address);
  });

  it('has a table of names that leaves out none of the largest, and every line adds up', () => {
    const byName = Map.groupBy(list, (row) => row.name!);
    const all = [...byName].map(([name, rows]) => ({ name, tokens: rows.length, usd: Math.round(sum(rows.map((row) => cents(row.usd_traded!))) / 100), famous: rows[0]!.famous_name === 'yes' })).filter((n) => n.famous).sort((a, b) => b.usd - a.usd);
    const rows = table('| Name | Tokens | Traded |');
    expect(rows.length).toBeGreaterThanOrEqual(10);
    rows.forEach(([label, tokens, usd], i) => {
      const { name } = all[i]!;
      if (name !== ACTRESS) expect(label!.split(' (')[0]).toBe(name);
      expect([number(tokens!), number(usd!)], label).toEqual([all[i]!.tokens, all[i]!.usd]);
    });
  });

  it('says how often the pot was handed on', () => {
    const [, ...changes] = moves();
    const handed = onePot.signals.find((s) => s.name === 'Handed on')!;
    expect(changes).toHaveLength(handed.of);
    const straight = changes.filter((row) => !row[2]!.includes('not straight'));
    expect(straight).toHaveLength(handed.hit);
    for (const row of straight) expect(row[2]).toContain('/tx/');
    // On July 3 the page of the payment shows the helper as its sender, so the row has to name it.
    expect(changes.filter((row) => row[2]!.includes('from the helper `0x'))).toHaveLength(1);
  });

  // Their pages open wallets of other people, or of a service that has nothing to do with it.
  it('links no payment of the days the money took a detour, and none of the first day', () => {
    for (const row of moves().filter((r) => /^(Apr&nbsp;20|Apr&nbsp;23|May&nbsp;12),/.test(r[0]!))) expect(row[2], row[0]).not.toContain('http');
    const { lines, text } = spotsOf(onePot).spots[0]!;
    expect(lines).toEqual([]);
    expect(text).toContain('$113,143');
    expect(moves()[0]![2]).toContain('$113,143');
  });

  it('has a table of trading wallets that adds up to all of it', () => {
    const traders = decode.split('## The 23 trading wallets')[1]!.split('\n').filter((line) => line.startsWith('| `0x')).map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));
    expect(traders).toHaveLength(wallets.trading);
    expect(sum(traders.map((row) => number(row.at(-2)!)))).toBe(totals.trades);
    expect(Math.abs(sum(traders.map((row) => number(row.at(-1)!))) - totals.usd)).toBeLessThanOrEqual(traders.length / 2);
  });

  // It held the pot from September 24 to November 11, and the token named Anthropic was traded with it on October 31.
  it('has the operator ID of the finding it started with', () => {
    expect(onePot.operatorAnchor).toBe(anthropicToken.operatorAnchor);
    expect(moves().map((row) => row[1]).join(' ')).toContain(onePot.operatorAnchor);
    const place = 1 + list.findIndex((row) => row.pools!.includes(anthropicToken.wheel.others.pool.address));
    expect(list[place - 1]!.name).toBe('Anthropic');
    expect(decode).toContain(`number ${place} on the list`);
  });

  it('is high confidence by the same rule as every case', () => {
    expect(onePot.linked.ties.wallets).toBe(wallets.money + wallets.trading);
    expect(confidenceOf(onePot.linked.ties)).toBe('High');
  });

  // The article and the drawing once had 14 outsiders, $308 and $86.
  it('tells the example with the numbers of its token', () => {
    const [volume, holders, traders] = onePot.seen.parts;
    const row = cards[example]!;
    expect([beads[example]!.name, row[OUTSIDERS], row[GIVEN], row[SMALL]]).toEqual(['NVIDIA 3x Long', 13, 2842, 200]);
    expect([volume!.pot, volume!.others]).toEqual([beads[example]!.usd, 390]);
    expect(volume!.text).toContain('$306 and sold for $84');
    expect(holders!.text).toContain('2,842 had only been given it');
    expect([traders!.pot, traders!.others]).toEqual([201, 13]);
    for (const words of ['13 outsiders', '$306', '$84', '0xd2c14fcdce5044bb5aeeeba8eca187d7c0d92b3d44553362066e4b19427c96cb']) expect(decode, words).toContain(words);
    for (const old of ['14 outsiders', '$308', '$86 ']) for (const text of [decode, JSON.stringify(onePot.seen)]) expect(text, old).not.toContain(old);
    // "Near the middle of the 347 since late July."
    const later = list.filter((x) => x.period_of_first_trade === 'since Jul 27').map((x) => Number(x.usd_traded)).sort((a, b) => a - b);
    const place = later.filter((usd) => usd < Number(list[example]!.usd_traded)).length / later.length;
    expect(Math.abs(place - 0.5)).toBeLessThan(0.1);
  });

  // True only for some of the time: gifts came first until the summer, and small wallets trade since late July.
  it('says of every token only what is true of it', () => {
    const before = cards.map((_, i) => list[i]!.period_of_first_trade !== 'since Jul 27');
    expect(cards.filter((row, i) => before[i] && row[SMALL])).toEqual([]);
    const text = everyToken().map((card) => card.text!);
    expect(text.filter((t, i) => before[i] && /small wallet/.test(t))).toEqual([]);
    expect(text.filter((t, i) => !cards[i]![SMALL] && /small wallet/.test(t))).toEqual([]);
    const started = text.filter((t) => t.includes('given it before the first trade')).length;
    expect(started).toBeGreaterThan(600);
    expect(started).toBeLessThan(totals.tokens);
  });

  it('never calls the day the count starts the beginning', () => {
    const said = [decode, JSON.stringify({ ...onePot, strand: undefined })].join(' ').toLowerCase();
    for (const words of ['since it began', 'the first day', 'unbroken', 'same $200,000', 'same dollars every']) expect(said, words).not.toContain(words);
    expect(JSON.stringify(onePot.linked.steps[0])).toContain('since March 29');
  });

  // Buyers, the small wallets, the people who were given tokens and the wallets the pot was parked with are counted, never shown.
  it('names only the group, its tokens and its pools', () => {
    const traders = decode.split('## The 23 trading wallets')[1]!;
    const money = moves().flatMap((row) => [...addresses(row[1]!), ...(row[2]!.includes('from the helper') ? [] : addresses(row[2]!))]);
    // Four more were helpers: the pot only went in and out through them.
    const helper = moves().flatMap((row) => addresses(row[2]!)).filter((a) => !money.includes(a));
    const march = addresses(decode.split('## Why it looks like one operator')[1]!.split('\n## ')[0]!);
    const group = new Set([...money, ...helper, ...march, ...addresses(traders)]);
    expect(new Set(money).size).toBe(wallets.money);
    expect(group.size).toBe(wallets.money + wallets.trading + 4);
    const tokens = list.map((row) => row.token!);
    const pools = new Set(list.flatMap((row) => addresses(row.pools!)));
    const known = new Set([...group, ...tokens, ...pools]);
    for (const text of [decode, JSON.stringify(onePot), JSON.stringify(cards), JSON.stringify(data)]) expect(addresses(text).filter((a) => !known.has(a))).toEqual([]);
    for (const a of addresses(JSON.stringify(cards))) expect(tokens, a).toContain(a);
    // The list has its columns, and nobody's address in any other.
    for (const row of list) expect(addresses(Object.values(row).join(' '))).toEqual(addresses(`${row.token} ${row.pools}`));
    expect(decode).not.toMatch(/0x[0-9a-f]+(…|\.\.\.)/);
  });

  it('never says closely what outsiders paid for one token', () => {
    expect(new Set(cards.map((row) => row[PAID]))).toEqual(new Set([null, 'less than $100', 'less than $1,000', 'more than $1,000']));
    expect(cards.filter((row) => !(Number(row[OUTSIDERS]) >= 3) && row[PAID])).toEqual([]);
    expect(cards.filter((row) => [1, 2].includes(Number(row[OUTSIDERS])))).toEqual([]);
    expect(everyToken().filter((card) => /\b(1|2) outsiders? /.test(card.text!))).toEqual([]);
    // Single buyers: rounded to the thousand, without a day or a month.
    const lost = decode.split('The largest loss of one wallet')[1]!.split('\n')[0]!;
    expect(lost.match(/\$[\d,]+/g)!.every((usd) => usd.endsWith(',000'))).toBe(true);
    expect(lost).not.toMatch(/January|February|March|April|May|June|July|August|September|October|November|December/);
    expect(head).toBe('name,famous_name,token,pools,period_of_first_trade,first_trade_utc,last_trade_utc,trades,usd_traded,largest_trade_usd');
  });

  it('accuses nobody', () => {
    const said = decode.toLowerCase().replace(/\(https?:[^)]*\)/g, '');
    for (const word of ['fraud', 'fake', 'wash', 'scam', 'rug ', 'stole', 'criminal', 'victim', '\u2014']) expect(said, word).not.toContain(word);
    expect(said).toContain("we don't know");
    expect(said).toContain('likely held by one operator');
  });

  it('is on the page of its article', () => {
    expect(getCase('one-pot-22-billion')).toBe(onePot);
    expect(existsSync(join(root, 'deliverables', onePot.slug, 'decode.md'))).toBe(true);
  });
});
