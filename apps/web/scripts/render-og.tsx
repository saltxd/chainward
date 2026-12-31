/**
 * Renders the static share cards with the same components and fonts as the live
 * /api/.../og routes, so a static PNG and its route never drift apart.
 *
 *   pnpm --filter @chainward/web og:render default          public/chainward-og-card.png
 *   pnpm --filter @chainward/web og:render home             public/story/og-threads.png
 *   pnpm --filter @chainward/web og:render screen           public/story/og-winners.png
 *   pnpm --filter @chainward/web og:render decodes [slug…]  public/decodes/<slug>/og.png
 *                                                            (no slugs: every decode that already has one)
 *   pnpm --filter @chainward/web og:render all              all of the above
 *   pnpm --filter @chainward/web og:render preview <dir>    sample report, decode and default cards into <dir>
 *
 * Runs from apps/web (the pnpm filter does that): fonts and decodes resolve from process.cwd().
 */
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { ReactElement } from 'react';
import type { RiskReport } from '../src/lib/api';
import { bankr, sky } from '../src/cases/bankr-season-2';
import { dots, drawStars, type StarFrame } from '../src/components/evidence/stars';
import { getDecodeBySlug } from '../src/lib/decodes';
import { DecodeCard, DefaultCard, HomeCard, OG_SIZE, ReportCard, ScreenCard } from '../src/lib/og/cards';
import { decodeCard, reportCard } from '../src/lib/og/model';
import { cardResponse } from '../src/lib/og/render';

const PUBLIC_DIR = join(process.cwd(), 'public');

async function renderTo(path: string, element: ReactElement, size: { width: number; height: number }): Promise<void> {
  const res = await cardResponse(element, size);
  const png = Buffer.from(await res.arrayBuffer());
  await mkdir(join(path, '..'), { recursive: true });
  await writeFile(path, png);
  console.log(`[og] wrote ${path.replace(`${process.cwd()}/`, '')} (${Math.round(png.length / 1024)} KB)`);
}

function staticDecodeSlugs(): string[] {
  const dir = join(PUBLIC_DIR, 'decodes');
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, 'og.png')))
    .map((d) => d.name)
    .sort();
}

async function renderDefault(): Promise<void> {
  await renderTo(join(PUBLIC_DIR, 'chainward-og-card.png'), <DefaultCard />, OG_SIZE.default);
}

/** WhatsApp shows no preview picture over 600 KB. 256 colours bring the card with the photo-like picture well under that. */
async function slim(path: string): Promise<void> {
  // Next brings sharp along; it isn't a dependency of ours.
  const sharp = createRequire(createRequire(import.meta.url).resolve('next/package.json'))('sharp');
  const png: Buffer = await sharp(await readFile(path)).png({ palette: true, colours: 256, effort: 10 }).toBuffer();
  await writeFile(path, png);
  console.log(`[og] slimmed to ${Math.round(png.length / 1024)} KB`);
}

async function renderHome(): Promise<void> {
  const picture = await readFile(join(process.cwd(), 'scripts/story/og-threads.jpg'));
  const card = <HomeCard picture={`data:image/jpeg;base64,${picture.toString('base64')}`} />;
  const path = join(PUBLIC_DIR, 'story', 'og-threads.png');
  await renderTo(path, card, OG_SIZE.default);
  await slim(path);
}

/** The map of winners from /screen, laid out for the right half of a card: bolder, because a chat shows it at a third. */
const CARD_FRAME: StarFrame = {
  width: 640,
  height: 630,
  hubs: [
    { at: [318, 262], reach: [138, 196] },
    { at: [500, 524], reach: [52, 68] },
  ],
  link: 27,
  edge: 8,
};

function winnersPicture(): string {
  const d = drawStars(sky, CARD_FRAME);
  const line = (path: string, colour: string, width: number, more = '') => `<path d="${path}" stroke="${colour}" stroke-width="${width}" ${more}/>`;
  const hub = ([x, y]: readonly [number, number]) => `<circle cx="${x}" cy="${y}" r="17" fill="#0a0a0a" stroke="#c5212c" stroke-width="3"/><circle cx="${x}" cy="${y}" r="8.5" fill="#ece5d8"/>`;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 630" width="1280" height="1260" fill="none" stroke-linecap="round">`,
    line(dots(d.quiet), '#8c8373', 4),
    line(d.looseTies, '#8c8373', 1.8),
    line(dots(d.loose), '#b9af9e', 6),
    ...d.off.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.4" fill="#0a0a0a" stroke="#8c8373" stroke-width="1.8"/>`),
    line(d.paid + d.ties, '#c5212c', 10, 'opacity="0.16"'),
    line(d.paid + d.ties, '#d0262f', 2.8),
    line(dots([...d.winners, d.aside, ...d.knots].flat()), '#ece5d8', 9),
    ...d.hubs.map(hub),
    '</svg>',
  ].join('');
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

async function renderScreen(): Promise<void> {
  const card = <ScreenCard picture={winnersPicture()} linked={bankr.linked.wallets} winners={bankr.winners} />;
  const path = join(PUBLIC_DIR, 'story', 'og-winners.png');
  await renderTo(path, card, OG_SIZE.default);
  await slim(path);
}

async function renderDecodes(slugs: string[]): Promise<void> {
  const list = slugs.length > 0 ? slugs : staticDecodeSlugs();
  for (const slug of list) {
    const decode = getDecodeBySlug(slug);
    if (!decode) throw new Error(`no published decode with slug "${slug}"`);
    await renderTo(join(PUBLIC_DIR, 'decodes', slug, 'og.png'), <DecodeCard card={decodeCard(decode.meta)} />, OG_SIZE.wide);
  }
}

function sampleReport(verdict: RiskReport['verdict'], over: Partial<RiskReport> = {}, window: Record<string, unknown> = {}): RiskReport {
  return {
    address: '0x4baadba26c3c0bdef9e8faf173925d463aa53bb2',
    chain: 'base',
    verdict,
    band: 'low-signal',
    flags: [],
    not_assessed: [],
    freshness: { as_of_block: 1, generated_at: new Date().toISOString(), ttl_state: 'fresh' },
    coverage: {
      checks: [],
      window: {
        transfers_scanned: 242,
        transfers_truncated: false,
        transfers_30d: 242,
        unique_counterparties_30d: 10,
        latest_transfer_at: new Date(Date.now() - 3 * 3_600_000).toISOString(),
        sent_tx_count: 117,
        wallet_type: 'eoa',
        survival: 'active',
        ...window,
      },
    },
    classifier_version: 'preview',
    view_count: 0,
    disclaimer: '',
    ...over,
  } as RiskReport;
}

async function renderPreview(dir: string): Promise<void> {
  const address = '0x4baadba26c3c0bdef9e8faf173925d463aa53bb2';
  const samples: Record<string, RiskReport | null> = {
    pay: sampleReport({ label: 'pay', text: 'Pay', reason: 'Active.', limits: '' }),
    hold: sampleReport(
      { label: 'hold', text: 'Hold', reason: 'Stranded USDC.', limits: '' },
      {
        flags: [
          {
            id: 'stranded_value',
            severity: 'high',
            title: 'USDC balance held in a dormant wallet',
            evidence: 'Holds 5451.386272 USDC while classified dormant.',
            source: '',
          },
        ],
      },
      { transfers_30d: 0, unique_counterparties_30d: 0, latest_transfer_at: null },
    ),
    inactive: sampleReport(
      { label: 'unknown', text: 'Unknown', reason: 'No transfers.', limits: '' },
      {},
      { transfers_30d: 0, unique_counterparties_30d: 0, latest_transfer_at: null, sent_tx_count: 43 },
    ),
    'no-track-record': sampleReport(
      { label: 'unknown', text: 'Unknown', reason: 'No transfers.', limits: '' },
      {},
      { transfers_30d: 0, unique_counterparties_30d: 0, latest_transfer_at: null, sent_tx_count: 0 },
    ),
    ask: null,
  };
  for (const [name, report] of Object.entries(samples)) {
    await renderTo(join(dir, `report-${name}.png`), <ReportCard card={reportCard(report, address, 'Base')} />, OG_SIZE.wide);
  }
  const [first] = staticDecodeSlugs();
  const decode = first ? getDecodeBySlug(first) : null;
  if (decode) await renderTo(join(dir, 'decode.png'), <DecodeCard card={decodeCard(decode.meta)} />, OG_SIZE.wide);
  await renderTo(join(dir, 'default.png'), <DefaultCard />, OG_SIZE.default);
}

const [command, ...rest] = process.argv.slice(2);
switch (command) {
  case 'default':
    await renderDefault();
    break;
  case 'home':
    await renderHome();
    break;
  case 'screen':
    await renderScreen();
    break;
  case 'decodes':
    await renderDecodes(rest);
    break;
  case 'all':
    await renderDefault();
    await renderHome();
    await renderScreen();
    await renderDecodes([]);
    break;
  case 'preview':
    if (!rest[0]) throw new Error('usage: og:render preview <dir>');
    await renderPreview(rest[0]);
    break;
  default:
    console.error('usage: og:render default | home | decodes [slug…] | all | preview <dir>');
    process.exit(2);
}
