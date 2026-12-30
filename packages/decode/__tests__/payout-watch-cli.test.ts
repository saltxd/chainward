import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TRANSFER_TOPIC, addressTopic } from '../src/data-fetch.js';

const ROOT = join(import.meta.dirname, '../../..');
const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
const hex = (n: number) => `0x${n.toString(16)}`;
const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'payout-watch-'));
  writeFileSync(join(dir, 'list.csv'), [1, 2, 3, 4, 5].map(a).join('\n'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function run(args: string[], env: Record<string, string>): Promise<{ code: number; out: string }> {
  return new Promise((done) => {
    execFile(join(ROOT, 'node_modules/.bin/tsx'), [join(ROOT, 'scripts/payout-watch.ts'), ...args], { env: { ...process.env, ...env } }, (err, stdout, stderr) =>
      done({ code: err ? Number(err.code) : 0, out: stdout + stderr }),
    );
  });
}

describe('pnpm payout:watch', () => {
  it('posts what is new, and posts it again next time when the message could not be sent', async () => {
    // One server stands in for the node and for Discord: five wallets pay one address at block 500.
    const posts: string[] = [];
    let discord = 500;
    const answer = (method: string, params: unknown[]): unknown => {
      if (method === 'eth_blockNumber') return hex(2_000);
      if (method === 'eth_getBlockByNumber') return { timestamp: hex(1_790_000_000 + 2 * Number(params[0])) };
      if (method === 'eth_getCode') return '0x';
      const f = params[0] as { fromBlock: string; toBlock: string };
      if (Number(f.fromBlock) > 500 || Number(f.toBlock) < 500) return [];
      return [1, 2, 3, 4, 5].map((n) => ({ address: USDC, topics: [TRANSFER_TOPIC, addressTopic(a(n)), addressTopic(a(99))], data: hex(10_000_000), blockNumber: hex(500), transactionHash: hex(n), logIndex: hex(n) }));
    };
    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => {
        if (req.url === '/discord') {
          posts.push(body);
          res.writeHead(discord).end();
          return;
        }
        const { method, params } = JSON.parse(body) as { method: string; params: unknown[] };
        res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: answer(method, params) }));
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const env = { PAYOUT_WATCH_RPC_URL: base, PAYOUT_WATCH_WEBHOOK: `${base}/discord` };
    const args = ['--in', join(dir, 'list.csv'), '--since', '1', '--until', '1000', '--notify'];
    try {
      const failed = await run(args, env);
      expect(failed).toMatchObject({ code: 1 });
      expect(existsSync(join(dir, 'payout-watch.json'))).toBe(false);
      discord = 204;
      const sent = await run(args, env);
      expect(sent.code, sent.out).toBe(2);
      const message = JSON.parse(posts[1]!) as { content: string; allowed_mentions: object };
      expect(message.content).toContain('5 of the 5 wallets on the list sent $50.00 to one address at the same moment. Suspected:');
      expect(message.allowed_mentions).toEqual({ parse: [] });
      const again = await run(args.filter((x) => x !== '--since' && x !== '1').map((x) => (x === '1000' ? '1500' : x)), env);
      expect(again.code, again.out).toBe(0);
      expect(posts).toHaveLength(2);
    } finally {
      server.close();
    }
  }, 60_000);
});
