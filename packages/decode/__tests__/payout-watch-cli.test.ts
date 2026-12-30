import { execFile } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TRANSFER_TOPIC, addressTopic } from '../src/data-fetch.js';

const ROOT = join(import.meta.dirname, '../../..');
const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
const hex = (n: number) => `0x${n.toString(16)}`;
const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
/** A block every two seconds, the newest one now. Six hours are 10,800 blocks. */
const HEAD = 30_000;
const PAID_AT = 500;

let dir: string;
let server: Server;
let base: string;
let posts: string[];
let read: [number, number][];
let discord: number;
/** Logs from this block on are refused. */
let refuseFrom: number;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'payout-watch-'));
  writeFileSync(join(dir, 'list.csv'), [1, 2, 3, 4, 5].map(a).join('\n'));
  [posts, read, discord, refuseFrom] = [[], [], 204, Infinity];
  const started = Math.floor(Date.now() / 1000);
  const timeOf = (block: number) => started - 2 * (HEAD - block);
  // One server stands in for the node and for Discord: five wallets pay one address in one block.
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      if (req.url === '/discord') {
        posts.push((JSON.parse(body) as { content: string }).content);
        expect(JSON.parse(body)).toMatchObject({ allowed_mentions: { parse: [] } });
        return res.writeHead(discord).end();
      }
      const { method, params } = JSON.parse(body) as { method: string; params: [unknown] };
      const say = (result: unknown) => res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result }));
      if (method === 'eth_getCode') return say('0x');
      if (method === 'eth_blockNumber') return say(hex(HEAD));
      if (method === 'eth_getBlockByNumber') {
        const block = params[0] === 'latest' ? HEAD : Number(params[0]);
        return say({ number: hex(block), timestamp: hex(timeOf(block)) });
      }
      const f = params[0] as { fromBlock: string; toBlock: string; topics: (string[] | null)[] };
      const [from, to] = [Number(f.fromBlock), Number(f.toBlock)];
      if (to >= refuseFrom) return res.writeHead(503).end();
      // What the listed wallets sent; the look at who else paid an address goes back a day on purpose.
      if (f.topics[1]) read.push([from, to]);
      const inside = from <= PAID_AT && to >= PAID_AT;
      return say(
        (inside ? [1, 2, 3, 4, 5] : []).map((n) => ({
          address: USDC,
          topics: [TRANSFER_TOPIC, addressTopic(a(n)), addressTopic(a(99))],
          data: hex(10_000_000),
          blockNumber: hex(PAID_AT),
          blockTimestamp: hex(timeOf(PAID_AT)),
          transactionHash: hex(n),
          logIndex: hex(n),
        })),
      );
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterEach(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

function run(...args: string[]): Promise<{ code: number; out: string }> {
  const env = { ...process.env, PAYOUT_WATCH_RPC_URLS: base, PAYOUT_WATCH_WEBHOOK: `${base}/discord` };
  return new Promise((done) => {
    execFile(join(ROOT, 'node_modules/.bin/tsx'), [join(ROOT, 'scripts/payout-watch.ts'), '--in', join(dir, 'list.csv'), '--notify', ...args], { env }, (err, stdout, stderr) =>
      done({ code: err ? Number(err.code) : 0, out: stdout + stderr }),
    );
  });
}
const file = (name: string) => join(dir, name);
const savedTo = () => (JSON.parse(readFileSync(file('payout-watch.json'), 'utf8')) as { state: { to: { block: number } } }).state.to.block;

describe('pnpm payout:watch', () => {
  it('posts what is new, and posts it again next time when the message could not be sent', async () => {
    discord = 500;
    expect((await run('--since', '1', '--until', '1000')).code).toBe(1);
    expect(existsSync(file('payout-watch.json'))).toBe(false);
    // Discord was down, not the chain.
    expect(existsSync(file('payout-watch-health.json'))).toBe(false);
    discord = 204;
    const sent = await run('--since', '1', '--until', '1000');
    expect(sent.code, sent.out).toBe(2);
    expect(posts[1]).toContain('5 of the 5 wallets on the list sent $50.00 to one address at the same moment. Suspected:');
    const again = await run('--until', '1500');
    expect(again.code, again.out).toBe(0);
    expect(posts).toHaveLength(2);
  }, 60_000);

  it('keeps what it read when the node refuses halfway, goes on from there, and stays two minutes behind', async () => {
    refuseFrom = 15_000;
    const cut = await run('--since', '1');
    expect(cut.code, cut.out).toBe(1);
    expect(cut.out).toMatch(/Everything up to .* is saved/);
    expect(savedTo()).toBe(10_800);
    // Who else paid the address the day after was behind the refusal, too.
    expect(posts).toHaveLength(1);
    expect(posts[0]).toContain('We could not check who else uses that address.');
    refuseFrom = Infinity;
    read = [];
    const rest = await run();
    expect(rest.code, rest.out).toBe(2);
    expect(posts).toHaveLength(2);
    expect(posts[1]).toContain('Suspected: one owner is emptying them.');
    expect(Math.min(...read.map(([from]) => from))).toBe(10_801);
    expect(savedTo()).toBe(HEAD - 60);
  }, 90_000);

  it('says once that it can not see, and once that it can again', async () => {
    refuseFrom = 0;
    const minutesAgo = (m: number) => Math.floor(Date.now() / 1000) - m * 60;
    writeFileSync(file('payout-watch-health.json'), JSON.stringify({ failingSince: minutesAgo(10), told: false }));
    await run('--since', '1');
    expect(posts).toEqual([]);
    writeFileSync(file('payout-watch-health.json'), JSON.stringify({ failingSince: minutesAgo(31), told: false }));
    await run('--since', '1');
    await run('--since', '1');
    expect(posts).toHaveLength(1);
    expect(posts[0]).toContain('has not been able to read the chain for 30 minutes or more. Nothing after');
    expect(posts[0]).toContain('has been checked, so silence does not mean nothing happened.');
    refuseFrom = Infinity;
    await run('--since', '20000');
    expect(posts).toHaveLength(2);
    expect(posts[1]).toContain('reads the chain again');
    expect(JSON.parse(readFileSync(file('payout-watch-health.json'), 'utf8'))).toEqual({ failingSince: null, told: false });
  }, 120_000);
});
