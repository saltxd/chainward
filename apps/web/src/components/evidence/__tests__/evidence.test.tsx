import ReactMarkdown from 'react-markdown';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { fourAgents } from '@/cases/four-agents-one-wallet';
import { termix } from '@/cases/termix-on-chain';
import { addressBook } from '@/lib/addressBook';
import { CHIP_TAG, rehypeChips } from '@/lib/rehypeChips';
import { AGENTS_TALL, AGENTS_WIDE, FLOW_TALL, FLOW_WIDE, drawAgents, drawFlow } from '../agents';
import { CaseFigures } from '../CaseFigures';
import { LinkedWallets } from '../LinkedWallets';
import { MoneyFlow } from '../MoneyFlow';
import { TALL, WIDE, drawThreads, ringOfWallets, spindle } from '../threads';
import { Twins } from '../Twins';
import { WalletChip, type WalletChipProps } from '../WalletChip';

const A = '0x1111aaaabbbbccccddddeeeeffff000011112222';
const plain = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
const dots = (d: string) => d.match(/h\.01/g)?.length ?? 0;

describe('wallet chip', () => {
  it('shows the short form and gives the whole one to the link and to a screen reader', () => {
    const html = renderToStaticMarkup(<WalletChip value={A} chain="base" label="Collecting wallet" />);
    expect(plain(html)).toContain('Collecting wallet 0x1111…2222');
    expect(html).toContain(`href="https://basescan.org/address/${A}"`);
    expect(html).toContain(`title="${A}"`);
    expect(html).toContain(`aria-label="Collecting wallet ${A}, on BaseScan"`);
    expect(html).toContain('aria-label="Copy address 0x1111…2222"');
  });
});

describe('chips in an article', () => {
  const article = (md: string) =>
    renderToStaticMarkup(
      <ReactMarkdown
        rehypePlugins={[rehypeChips(addressBook(md))]}
        components={{ [CHIP_TAG]: (p: WalletChipProps) => <WalletChip {...p} /> } as Record<string, unknown>}
      >
        {md}
      </ReactMarkdown>,
    );

  it('replaces a linked address and a shortened one in code', () => {
    const html = article(`[0x1111…2222](https://bscscan.com/address/${A}) paid. Later \`0x1111…2222\` paid again.`);
    expect(html.match(/class="chip chip--address"/g)).toHaveLength(2);
    expect(html.match(new RegExp(`href="https://bscscan.com/address/${A}"`, 'g'))).toHaveLength(2);
  });

  it('leaves words that link to an explorer, code blocks and headings alone', () => {
    const html = article(`# About \`${A}\`\n\n[the payer](https://basescan.org/address/${A})\n\n\`\`\`\n${A}\n\`\`\``);
    expect(html).not.toContain('class="chip');
    expect(html).toContain('>the payer</a>');
  });
});

describe('the drawing', () => {
  it.each([['wide', WIDE], ['tall', TALL]] as const)('has one dot for every wallet and stays inside its frame, %s', (_name, f) => {
    const d = drawThreads(termix.linked.threads, f);
    expect(dots(d.wallets) + dots(d.cashedWallets)).toBe(termix.linked.wallets);
    expect(dots(d.cashedWallets)).toBe(termix.linked.ties.sameCashOut);
    const points = [...`${d.wallets}${d.cashedWallets}`.matchAll(/M([\d.-]+) ([\d.-]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
    for (const [x, y] of points) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(f.width);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(f.height);
    }
    // Two wallets on one spot would count as one to the eye.
    expect(new Set(points.map(String)).size).toBe(points.length);
  });

  it('puts the longest in the middle', () => {
    const order = spindle([1, 5, 3, 4, 2], (n) => n);
    expect(order.indexOf(5)).toBe(2);
    expect([order[0], order.at(-1)].sort()).toEqual([1, 2]);
  });

  it('draws the same ring every time, one dot a wallet', () => {
    const ring = ringOfWallets(326, 128, 150, 22);
    expect(dots(ring)).toBe(326);
    expect(ringOfWallets(326, 128, 150, 22)).toBe(ring);
  });
});

describe('the figures', () => {
  const html = [<LinkedWallets key="a" file={termix} />, <MoneyFlow key="b" file={termix} />, <Twins key="c" file={termix} />].map((f) => renderToStaticMarkup(f)).join('');
  const text = plain(html);

  it('say the point and the dollars in words, before the drawing', () => {
    expect(text.indexOf('$10,000 was passed around until it looked like $303,070 of business.')).toBeLessThan(text.indexOf('Aug 7'));
    expect(text).toContain('326 wallets, likely one operator.');
    expect(text).toContain('Dollars flagged $303,070');
    expect(text).toContain('Confidence High');
    expect(text).toContain('79 wallets to 1 address, 1 hop, in 98 seconds');
  });

  it('tell a screen reader what the drawing shows', () => {
    for (const [, label] of html.matchAll(/role="img" aria-label="([^"]+)"/g)) expect(label).toContain('One account pays 40 wallets');
  });

  it('claim no more than we know, and never money saved', () => {
    expect(text).not.toMatch(/\bsaved\b|\bproves?\b|\bfraud|\bcriminal|\bscam/i);
    expect(text).not.toContain('—');
  });

  it('link every wallet they name', () => {
    const shown = text.match(/0x[0-9a-f]{4,6}…[0-9a-f]{4,6}/gi)!;
    const links = html.match(/class="chip-go" href="https:\/\/basescan\.org\/address\/0x[0-9a-fA-F]{40}"/g)!;
    expect(links).toHaveLength(shown.length);
  });
});

describe('several agents, one owner', () => {
  const sweeps = fourAgents.agents.map((a) => a.sweeps.count);

  it.each([['wide', AGENTS_WIDE], ['tall', AGENTS_TALL]] as const)('has a dot for every buyer and a line for every payment to the owner, %s', (_name, f) => {
    const d = drawAgents(fourAgents.linked.crowd, sweeps, f);
    expect(dots(d.all)).toBe(1101);
    expect(dots(d.all) + dots(d.some)).toBe(1152);
    expect(d.sweeps.match(/M/g)).toHaveLength(sweeps.reduce((a, b) => a + b));
    for (const [, x, y] of `${d.all}${d.some}`.matchAll(/M([\d.-]+) ([\d.-]+)/g)) {
      expect(Number(x)).toBeGreaterThan(0);
      expect(Number(x)).toBeLessThan(f.width);
      expect(Number(y)).toBeGreaterThan(0);
      expect(Number(y)).toBeLessThan(f.height);
    }
  });

  it.each([['wide', FLOW_WIDE], ['tall', FLOW_TALL]] as const)('draws the money to scale, %s', (_name, f) => {
    const d = drawFlow(fourAgents.agents, f);
    const size = (b: { width: number; height: number }) => (f === FLOW_TALL ? b.width : b.height);
    const all = d.agents.reduce((n, b) => n + size(b), 0);
    expect(size(d.to[0]!) / all).toBeCloseTo(200_864.85 / 255_560.94, 2);
    expect(size(d.from[1]!) / all).toBeCloseTo(36_972.84 / 255_560.94, 2);
    for (const b of [...d.from, ...d.agents, ...d.to]) {
      expect(b.x + b.width).toBeLessThanOrEqual((f === FLOW_TALL ? f.breadth : f.length) + 0.2);
      expect(b.y + b.height).toBeLessThanOrEqual((f === FLOW_TALL ? f.length : f.breadth) + 0.2);
    }
  });

  const html = renderToStaticMarkup(<CaseFigures file={fourAgents} />);
  const text = plain(html);

  it('say the point and the dollars in words, before the drawing', () => {
    expect(text.indexOf('One wallet made four agents and collected $200,865 from them.')).toBeLessThan(text.indexOf('The buyers'));
    expect(text).toContain('Four agents, likely one operator.');
    expect(text).toContain('Dollars flagged $200,865');
    expect(text).toContain('Confidence High');
  });

  it('link every payment and wallet they name, and claim no more than we know', () => {
    const shown = text.match(/0x[0-9a-f]{4,6}…[0-9a-f]{4,6}/gi)!;
    expect(html.match(/class="chip-go" href="https:\/\/basescan\.org\/address\/0x[0-9a-fA-F]{40}"/g)).toHaveLength(shown.length);
    expect(html.match(/basescan\.org\/tx\/0x[0-9a-f]{64}"/g)!.length).toBeGreaterThanOrEqual(4 * 3);
    expect(text).not.toMatch(/\bsaved\b|\bproves?\b|\bfraud|\bcriminal|\bscam/i);
    expect(text).not.toContain('—');
  });
});
