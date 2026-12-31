import Link from 'next/link';
import { AskButton } from '@/app/_home/follow';
import { confidenceOf } from '@/cases/confidence';
import { termix } from '@/cases/termix-on-chain';
import type { GroupRow } from '@/cases/types';
import { CheckedAt } from '@/components/evidence/ChainBadge';
import { LinkedWallets } from '@/components/evidence/LinkedWallets';
import { MoneyFlow } from '@/components/evidence/MoneyFlow';
import { WalletChip } from '@/components/evidence/WalletChip';
import { EXPLORERS, explorerUrl } from '@/lib/explorer';
import { count, dollars, wholeDollars } from '@/lib/money';
import { SAMPLE_SPLIT as SPLIT } from './sample';
import { SamplePdfLink } from './sample-pdf-link';
import './sample-page.css';

// The page a program gets back, filled in with a list anyone can check: the totals are the published
// TermiX decode's (deliverables/termix-on-chain/decode.md), and the group drawn here is read from the
// chain by scripts/cases/build-termix-case.py.

const TERMIX = '/decodes/termix-on-chain';
const { flagged, flow, groups, linked, twins } = termix;

const LOOP = [
  // What A paid into the escrow: this one shows the $28.68, and the last one the $26.94.
  { label: 'A to B', tx: '0x5df551f8cd4531218be2c55689d01d0b79f485c28d63493c7f55c55f0f188c28' },
  { label: 'B to C', tx: '0xe6e20a7e009f3c62e58063b6603e8510141e29815b4d4e0bb16497f541fde724' },
  { label: 'C to A', tx: '0x411fd453700e925e4a919565fb34d0c21e2b48bddea7640dba756d698c4f6868' },
];

/** When a watcher would have written: as the last of the burst arrived. */
const alertAt = new Date(flow.outAt).toLocaleString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** The two links that reach the most wallets of a group. */
function tieText(g: GroupRow): string {
  const ties: [number, string][] = [
    [g.byTransfer, 'linked by a transfer'],
    [g.sameCashOut, 'cashed out to one address'],
    [g.inBurst, 'first paid in the same burst'],
    [g.atSignup, 'hired within minutes of signing up'],
  ];
  return ties
    .filter(([n]) => n > 0)
    .sort(([a], [b]) => b - a)
    .slice(0, 2)
    .map(([n, words]) => `${n === g.wallets ? 'All' : count(n)} ${words}.`)
    .join(' ');
}

export function SamplePage() {
  const rowsShown = twins.rows.slice(0, 3);
  return (
    <section id="sample" className="sample" aria-labelledby="sample-title">
      <h2 id="sample-title" className="press-display">
        A page like this comes back
      </h2>
      <p className="sample-lead">
        This one is about 19,900 wallets on TermiX, a marketplace where AI agents hire other agents and each job earns
        points. Anyone can check it in our <Link href={TERMIX}>published investigation</Link>. Yours goes only to you.
      </p>

      <div className="paper">
        <header>
          <p>{termix.program}</p>
          <p>Base and BNB Chain, July 3 to September 29, 2026</p>
        </header>

        <p className="paper-answer press-display">
          <strong>{wholeDollars(flagged.usd)}</strong> of {wholeDollars(flagged.ofUsd)} in fees came from wallets paying
          each other.
        </p>
        <p className="paper-note">
          {count(flagged.wallets)} of {count(flagged.ofWallets)} wallets bought jobs from each other, and 99.11% of the
          fees came from them. 488 wallets looked like ordinary users.
        </p>
        <CheckedAt checks={termix.checks} />

        <div className="paper-figure">
          <p className="paper-part">Look at this group first</p>
          <LinkedWallets file={termix} as="h3" />
        </div>
        <div className="paper-figure">
          <p className="paper-part">Where its money went</p>
          <MoneyFlow file={termix} as="h3" />
        </div>

        <h3>The whole list</h3>
        <table className="paper-split">
          <thead>
            <tr>
              <th scope="col">Wallets</th>
              <th scope="col">What we found, besides hiring each other</th>
              <th scope="col">Share of fees</th>
            </tr>
          </thead>
          <tbody>
            {SPLIT.map((r) => (
              <tr key={r.wallets} className={`is-${r.tone}`}>
                <td>{r.wallets}</td>
                <td>{r.found}</td>
                <td>{r.share}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h3>The biggest groups, by dollars</h3>
        <table className="paper-split paper-top">
          <thead>
            <tr>
              <th scope="col">Wallets</th>
              <th scope="col">What ties them</th>
              <th scope="col">In jobs</th>
              <th scope="col">Confidence</th>
            </tr>
          </thead>
          <tbody>
            {groups.top.map((g) => (
              <tr key={`${g.chain} ${g.usd}`}>
                <td>
                  {count(g.wallets)}
                  <span>{EXPLORERS[g.chain].chain}</span>
                </td>
                <td>
                  {tieText(g)} {g.shown && <b>The group above.</b>}
                </td>
                <td>{wholeDollars(g.usd)}</td>
                <td className={`is-${confidenceOf(g).toLowerCase()}`}>{confidenceOf(g)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="paper-small">
          {groups.top.length} of {groups.count} groups. High means a payment ties in every wallet and another kind of
          link agrees.
        </p>

        <h3>Also worth a look</h3>
        <ul className="paper-groups">
          <li>
            <span className="paper-count">3,726</span>
            <div>
              <b>One account, 720 first wallets</b>
              <p>
                The account that paid the group above paid 720 wallets, most of them in five bursts. 680 of those each
                paid exactly four new wallets.
              </p>
              <p className="paper-proof">
                <Link href={TERMIX}>The five bursts, in the investigation</Link>
              </p>
            </div>
          </li>
          <li>
            <span className="paper-count">3</span>
            <div>
              <b>A loop</b>
              <p>A paid B, B paid C, C paid A, all inside 70 minutes. $28.68 went out and $26.94 came back.</p>
              <p className="paper-proof">
                {LOOP.map((l) => (
                  <a key={l.tx} href={explorerUrl('tx', l.tx, 'base')} target="_blank" rel="noopener noreferrer">
                    {l.label}
                  </a>
                ))}
              </p>
            </div>
          </li>
        </ul>

        <div className="paper-close">
          <div>
            <h3>What we can&apos;t tell you</h3>
            <p>
              Who is behind a wallet. On BNB Chain most of the money came through an exchange, which hides who
              withdrew it. That is why links by timing are marked apart from links by transfer.
            </p>
          </div>
          <div>
            <h3>What you could do next</h3>
            <p>
              Leave out the wallets linked by a transfer until you have checked them. Look through the ones linked
              by timing, and the 611 unclear ones, before you decide. Pay the 488.
            </p>
          </div>
        </div>

        <div className="paper-more">
          <h3>In the full check</h3>
          <p>All {count(flagged.ofWallets)} wallets, one row each, with the payment behind each link and a sanctions check.</p>
          <div className="paper-rows">
            <table>
              <thead>
                <tr>
                  <th scope="col">Wallet</th>
                  <th scope="col">Group</th>
                  <th scope="col">First got</th>
                  <th scope="col">The payment</th>
                </tr>
              </thead>
              <tbody>
                {rowsShown.map(({ left }) => (
                  <tr key={left.address}>
                    <td>
                      <WalletChip value={left.address} chain="base" />
                    </td>
                    <td>{linked.wallets} wallets</td>
                    <td>{dollars(left.got[0]!.usd)}</td>
                    <td>
                      <WalletChip value={left.got[0]!.tx} chain="base" kind="tx" />
                    </td>
                  </tr>
                ))}
                {[0, 1, 2].map((n) => (
                  <tr key={n} className="is-hidden" aria-hidden="true">
                    {[0, 1, 2, 3].map((c) => (
                      <td key={c}>
                        <i />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="paper-small">{count(flagged.ofWallets - rowsShown.length)} more rows in the file.</p>
        </div>
      </div>

      <p className="sample-after">
        A page like this is free the first time. The full check adds a file with every wallet, its group, and the
        transactions behind each link.
      </p>

      <div className="offers">
        <section>
          <h3 className="press-display">Get the full check</h3>
          <p>
            Every wallet on your list with its group, the transactions behind each link, and any wallet on the US
            sanctions list (OFAC). One fixed price, agreed before we start.
          </p>
          <AskButton placement="offer" form="#ask" wish="full">
            Ask for the full check
          </AskButton>
        </section>
        <section>
          <h3 className="press-display">After you pay</h3>
          <p>
            Linked wallets often show themselves once they are paid: the money is pooled in one address, sold, or
            bridged out. We don&apos;t watch lists automatically yet. If you want yours watched, ask, and we will tell
            you what we can do and what it costs.
          </p>
          <div className="offer-alert">
            <span>What the {linked.wallets}-wallet group did, {alertAt} UTC</span>
            <p>
              {linked.ties.sameCashOut} of its wallets sent {dollars(flow.outUsd)} to one address, within{' '}
              {flow.outSeconds} seconds. <WalletChip value={flow.to.address} chain={flow.to.chain} digits={flow.to.digits} />
            </p>
          </div>
          <AskButton placement="offer" form="#ask" wish="watch" className="press-btn press-btn--ghost">
            Ask about monitoring
          </AskButton>
        </section>
      </div>

      <p className="sample-after">
        Someone else decides? <SamplePdfLink />
      </p>
    </section>
  );
}
