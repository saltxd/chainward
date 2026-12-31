import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../server.js';

// check_payout_list through a real MCP client and server, against a faked ChainWard API:
// what it sends, how long it follows a look, and what an agent gets back at each end.
const ID = '3f0f2f4e-0000-4000-8000-000000000001';
const LIST = '0x4ed4e862860bed51a9570b96d89af5e1b0efefed, 100\n0x4baadba26c3c0bdef9e8faf173925d463aa53bb2, 50';
const LOOK = { result: '2 of the 2 wallets look linked, in one group.', next_step: 'https://chainward.ai/#ask' };

type Reply = { status?: number; data?: unknown; message?: string };
const running = (read: number): Reply => ({ data: { status: 'running', check_id: ID, wallets: 100, wallets_read: read, seconds_left: 105 - read } });
const ready: Reply = { data: { status: 'ready', look: LOOK } };

/** Calls the tool; the API gives `replies` in turn, and the last one from then on. */
async function call(args: Record<string, unknown>, replies: Array<Reply | Error>, tries = 5, stopWaiting = () => false) {
  const asked: Array<{ method: string; path: string; body: unknown }> = [];
  const server = createServer({
    baseUrl: 'https://api.test',
    checkPollMs: 0,
    checkPollTries: tries,
    stopWaiting,
    fetch: async (url, init) => {
      const reply = replies[Math.min(asked.length, replies.length - 1)]!;
      asked.push({ method: init.method ?? 'GET', path: new URL(url).pathname, body: init.body ? JSON.parse(String(init.body)) : undefined });
      if (reply instanceof Error) throw reply;
      const status = reply.status ?? 200;
      return new Response(JSON.stringify(status < 400 ? { success: true, data: reply.data } : { success: false, error: { code: 'X', message: reply.message } }), { status });
    },
  });
  const client = new Client({ name: 'test', version: '0.0.0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(b), client.connect(a)]);
  try {
    const res = await client.callTool({ name: 'check_payout_list', arguments: args });
    return { asked, isError: res.isError === true, text: (res.content as Array<{ text: string }>).map((c) => c.text).join('\n') };
  } finally {
    await client.close();
  }
}

describe('check_payout_list', () => {
  it('sends the list, follows the look, and passes the answer on', async () => {
    const res = await call({ list: LIST, chain: 'bsc' }, [running(0), running(40), ready]);
    assert.deepEqual(res.asked, [
      { method: 'POST', path: '/api/screen/looks', body: { list: LIST, chain: 'bsc' } },
      { method: 'GET', path: `/api/screen/looks/${ID}`, body: undefined },
      { method: 'GET', path: `/api/screen/looks/${ID}`, body: undefined },
    ]);
    assert.equal(res.isError, false);
    assert.deepEqual(JSON.parse(res.text), LOOK);
  });

  it('gives the id back when the look takes longer, and says not to send the list again', async () => {
    const res = await call({ list: LIST }, [running(0), running(30)]);
    assert.equal(res.asked.length, 6);
    assert.equal(res.isError, false);
    const parsed = JSON.parse(res.text) as Record<string, string>;
    assert.equal(parsed.check_id, ID);
    assert.match(parsed.status!, /no result yet/);
    assert.match(parsed.progress!, /30 of 100 wallets read, about 75 seconds to go/);
    assert.match(parsed.next!, /only this check_id/);
  });

  // On a deploy the server has seconds left: without the id the caller would have to start over.
  it('hands the id back at once when the server is about to stop', async () => {
    const res = await call({ list: LIST }, [running(0)], 4, () => true);
    assert.equal(res.asked.length, 1);
    assert.equal((JSON.parse(res.text) as Record<string, string>).check_id, ID);
  });

  it('takes a list or an id, not both: the answer would be to the other list', async () => {
    const res = await call({ list: LIST, check_id: ID }, [ready]);
    assert.equal(res.isError, true);
    assert.match(res.text, /Not both/);
    assert.equal(res.asked.length, 0);
  });

  it('goes on with an id alone, without a second look', async () => {
    const res = await call({ check_id: ID }, [ready]);
    assert.deepEqual(res.asked.map((q) => q.method), ['GET']);
    assert.deepEqual(JSON.parse(res.text), LOOK);
  });

  it('names no seconds while the senders are checked', async () => {
    const res = await call({ list: LIST }, [{ data: { status: 'running', check_id: ID, wallets: 100, wallets_read: 100 } }]);
    assert.match(res.text, /All 100 wallets are read. Now it checks who sent them the money/);
  });

  it('says that it has not started', async () => {
    const res = await call({ list: LIST }, [{ data: { status: 'waiting', check_id: ID, wallets: 2, wallets_read: 0, seconds_left: 7 } }]);
    assert.match(res.text, /It hasn't started yet. Another list may be read first/);
  });

  it('keeps the id when one question goes wrong', async () => {
    assert.deepEqual(JSON.parse((await call({ list: LIST }, [running(0), new Error('connection reset'), { status: 429, message: 'Too many requests' }, ready])).text), LOOK);
    assert.match((await call({ list: LIST }, [running(0), new Error('connection reset')])).text, new RegExp(ID));
  });

  // Each of these tells the agent, or the user, what to do next.
  it('passes on what the API says is wrong with a list, or where to go when the free looks are used up', async () => {
    const refusals = [
      { status: 400, message: 'One address was copied wrong: 0x12. Copy it again.' },
      { status: 429, message: "Today's 5 free quick looks for this internet address are used up. Try again tomorrow, or send us the list." },
      { status: 404, message: 'There is no look with this check_id. Send the list again.' },
    ];
    for (const refusal of refusals) {
      const res = await call({ list: LIST }, [refusal]);
      assert.equal(res.isError, true);
      assert.equal(res.text, refusal.message);
      assert.equal(res.asked.length, 1);
    }
  });

  it('says that a look failed', async () => {
    const res = await call({ list: LIST }, [running(0), { data: { status: 'failed', error: "ChainWard couldn't read the chain just now." } }]);
    assert.equal(res.isError, true);
    assert.equal(res.text, "ChainWard couldn't read the chain just now.");
  });

  it('asks for a list when it gets nothing, without calling the API', async () => {
    const res = await call({}, [ready]);
    assert.equal(res.isError, true);
    assert.match(res.text, /one wallet on each line/);
    assert.deepEqual(res.asked, []);
  });
});
