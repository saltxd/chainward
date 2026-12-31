import type { ReactNode } from 'react';
import { asideWallets, bankr, earned, ethFor, hubBnkr, hubWallets, later, paidFor, QUIET, quietBnkr, smallWallets, type TyingPayment, type Winner } from '@/cases/bankr-season-2';
import { Arrive } from '@/components/evidence/Arrive';
import { TxLink } from '@/components/evidence/TxLink';
import { WalletChip } from '@/components/evidence/WalletChip';
import { HUB_SAYS, WinnersMap, aboutDollars } from '@/components/evidence/WinnersMap';
import { count } from '@/lib/money';

const { linked, loose, small, groups, chain } = bankr;

export const VERDICT = `${linked.wallets} of ${count(bankr.winners)} winners look linked. The list looks mostly clean.`;

/** The same three calls as on the front page, one for every winner on the list. */
const CALLS = [
  {
    call: 'hold',
    word: 'Hold',
    wallets: linked.wallets,
    says: `look linked, in ${groups.length + small.length} groups. They earned ${aboutDollars(linked.bnkr)}. What they earned beyond the largest reward in each group is ${aboutDollars(linked.beyond)}.`,
    todo: "Don't pay them until you have asked.",
  },
  {
    call: 'look',
    word: 'Look',
    wallets: loose.wallets,
    says: `are tied to another winner, but not by enough to hold them. Friends pay each other too. Only a second check found ${loose.second} of them. They earned ${aboutDollars(loose.bnkr)}.`,
    todo: 'You may know them. It is your call.',
  },
  {
    call: 'pay',
    word: 'Pay',
    wallets: QUIET,
    says: `show nothing we would hold them for. Some have paid each other, which is common on this list. They earned ${aboutDollars(quietBnkr)}.`,
    todo: 'Pay them.',
  },
];

/** What speaks against it, said where the finding is said. */
const WEAK = [
  { cost: 'those 15 memberships cost $300, all 20 together earned', collected: 'only one has collected its reward' },
  { cost: 'all six memberships cost $120, together they earned', collected: 'none has collected its reward' },
];

/** What the check set aside, and why, so that nobody has to wonder whether we missed it. */
const LEFT_OUT: ReactNode[] = [
  'Payments alone. About four in ten winners have sent another winner a dollar or more, or got it.',
  <>
    Ten winners whose wallets were emptied into four others on May 19. That can look like one owner, but it was the day Bankr
    reported <a href="/decodes/bankr-hack-trace">14 hacked wallets</a>.
  </>,
  'Two wallets that gave 25 winners their first ETH in early 2025, long before the season. That looks like a giveaway.',
  'Exactly $250 to four winners in one payment. That looks like pay for something else.',
  'The wallet that takes the membership fee. 754 of the winners paid it in these months. The others may have joined earlier or paid another way.',
  'Ten winners who got their first ETH from the same wallet as another winner, with nothing else that ties them.',
];

const DID: Record<TyingPayment['way'], string> = { got: 'Got', sent: 'Sent', club: 'Membership' };
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });

function Row({ wallet }: { wallet: Winner }) {
  const when = (p: TyingPayment) => {
    const paid = ethFor(wallet, p);
    return paid ? later(paid.seconds) : day(p.at);
  };
  return (
    <tr>
      <th scope="row">
        <WalletChip value={wallet.address} chain={chain} digits={6} />
      </th>
      <td>
        {wallet.payments.map((p) => (
          <span key={p.tx + p.way + p.amount} className="sheet-paid">
            {DID[p.way]}{' '}
            <TxLink hash={p.tx} chain={chain}>
              {p.amount}
            </TxLink>
            {p.all && ', nearly all'}, {when(p)}
          </span>
        ))}
        {wallet.note && <span className="sheet-note">{wallet.note}</span>}
      </td>
      <td>{count(wallet.bnkr)}</td>
    </tr>
  );
}

function Payments({ index }: { index: number }) {
  const { wallets } = groups[index]!;
  return (
    <details className="sheet-all">
      <summary>All {wallets.length} wallets and their payments</summary>
      <p className="sheet-small">&ldquo;Nearly all&rdquo; means that next to nothing of that coin was left.</p>
      {/* A link to the table opens the fold by itself. The PDF has one. */}
      <table id={`group-of-${wallets.length}`} aria-label={`The group of ${wallets.length}: every winner, its payments and its reward`}>
        <thead>
          <tr>
            <th scope="col">Winner</th>
            <th scope="col">Payments with the shared wallet, and for the membership</th>
            <th scope="col">BNKR earned</th>
          </tr>
        </thead>
        <tbody>
          {wallets.map((w) => (
            <Row key={w.address} wallet={w} />
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** The page a customer gets, filled with a payout anyone can look up. */
export function WinnersSheet() {
  const shown = groups[0]!.wallets.filter(paidFor).slice(0, 3);
  return (
    <article className="sheet" aria-label="Sample result: Bankr Rewards, Season 2">
      <header className="sheet-bar">
        <b>{bankr.program}</b>
        <span>
          {count(bankr.winners)} winners on Base, {bankr.days}. One dot is one winner.
        </span>
      </header>

      <p className="sheet-verdict press-display">
        <em>{linked.wallets}</em> of {count(bankr.winners)} winners look linked. The list looks mostly clean.
      </p>
      <p className="sheet-jump">
        <a href="#bad">See a bad one</a>
      </p>

      <Arrive className="sheet-map">
        <WinnersMap verdict={VERDICT} />
        <ul className="lw-key">
          <li>
            <i className="key-pay" /> Hold: look linked
          </li>
          <li>
            <i className="key-loose" /> Look: tied, but not by enough
          </li>
          <li>
            <i className="key-dot key-dot--some" /> Pay: the rest
          </li>
          <li className="sheet-ours">Only lines mean something, not where a dot stands.</li>
        </ul>
      </Arrive>

      <div className="sheet-calls">
        {CALLS.map(({ call, word, wallets, says, todo }) => (
          <section key={call} className={`sheet-call sheet-call--${call}`}>
            <h3>
              <span>{word}</span> <b>{wallets}</b>
            </h3>
            <p>{says}</p>
            <p className="sheet-do">{todo}</p>
          </section>
        ))}
      </div>

      <section className="sheet-groups">
        <h3>The two largest groups</h3>
        <div className="sheet-two">
          {groups.map((g, i) => (
            <div key={g.hub} className="sheet-group">
              <h4>
                <b>{g.wallets.length}</b> winners tied to one wallet
              </h4>
              <WalletChip value={g.hub} chain={chain} label="The shared wallet" digits={6} />
              <p>{HUB_SAYS[i]}</p>
              <p>
                <b>What weakens it:</b> {WEAK[i]!.cost} {aboutDollars(earned(g))} in BNKR, and {WEAK[i]!.collected}.
              </p>
              <Payments index={i} />
            </div>
          ))}
        </div>
        <p className="sheet-both">
          In both groups the BNKR came to less than the memberships cost. But the season also promised AI credits, which the chain
          doesn&apos;t show. Each group could be one person, or a service that sets up accounts for others.
        </p>
        <p className="sheet-small">
          The other {linked.wallets - hubWallets} earned most of it, {aboutDollars(linked.bnkr - hubBnkr)}. {smallWallets} are in{' '}
          {small.length} small groups of two to five, and {asideWallets === 1 ? 'one is' : `${asideWallets} are`} tied to the group of{' '}
          {groups[0]!.wallets.length} by a second wallet. More than a plain payment ties them: one paid for the other&apos;s
          membership, say, or sent it nearly everything it had. Nobody is on hold because of one payment alone. This sample is public, so we only count them here. The full check
          lists every one.
        </p>
        <p className="sheet-small">
          We found no Bankr rule against a second account, so a link here is a question, not a broken rule. Is one of these wallets
          yours? Write to <a href="mailto:hello@chainward.ai">hello@chainward.ai</a> and we will look again.
        </p>
      </section>

      <div className="sheet-close">
        <section>
          <h3>What you could do next</h3>
          <p>
            Hold the {linked.wallets} back, and say publicly where to write if a reward is missing. If one of the shared wallets is
            yours, tell us, and we run the list again without it.
          </p>
        </section>
        <section>
          <h3>What we can&apos;t tell you</h3>
          <p>
            Who is behind a wallet. Links through an exchange, another chain or several wallets in a row mostly don&apos;t show, and
            most from before May 15 don&apos;t either, so there can be more than we found.
          </p>
        </section>
        <section className="is-wide">
          <h3>Some of what we left out on purpose</h3>
          <ul>
            {LEFT_OUT.map((what, i) => (
              <li key={i}>{what}</li>
            ))}
          </ul>
        </section>
      </div>

      <section className="sheet-more">
        <h3>In the full check</h3>
        <p>
          All {count(bankr.winners)} winners, one row each, with the payments behind each link and a sanctions check. None of them is on
          the US sanctions list (OFAC).
        </p>
        <div className="sheet-rows">
          <table aria-label={`${shown.length} rows of the file in the full check`}>
            <thead>
              <tr>
                <th scope="col">Winner</th>
                <th scope="col">Group</th>
                <th scope="col">What ties it</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((w) => {
                const { eth, fee, seconds } = paidFor(w)!;
                return (
                  <tr key={w.address}>
                    <th scope="row">
                      <WalletChip value={w.address} chain={chain} digits={6} />
                    </th>
                    <td>{groups[0]!.wallets.length} winners</td>
                    <td className="sheet-paid">
                      Got{' '}
                      <TxLink hash={eth.tx} chain={chain}>
                        {eth.amount}
                      </TxLink>{' '}
                      from the shared wallet, paid{' '}
                      <TxLink hash={fee.tx} chain={chain}>
                        {fee.amount}
                      </TxLink>{' '}
                      for the membership {later(seconds)}
                    </td>
                  </tr>
                );
              })}
              {[0, 1, 2].map((n) => (
                <tr key={n} className="is-hidden" aria-hidden="true">
                  {[0, 1, 2].map((c) => (
                    <td key={c}>
                      <i />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="sheet-small">{count(bankr.winners - shown.length)} more rows in the file.</p>
      </section>

      <footer className="sheet-small">
        From the {bankr.payouts} transactions that paid the season, every token payment of the winners on Base from May 15 to
        October 19, their ETH payments from July 10 on without the smallest (of one very busy wallet only the latest) and some
        of the earlier ones, what winners paid each other in dollars or BNKR since January 2025, and who sent each winner its
        first ETH. Collected or not: as of {bankr.priceDay}. Dollars at the price of that day: about ${bankr.price} for one
        BNKR, Bankr&apos;s own token.
      </footer>
    </article>
  );
}
