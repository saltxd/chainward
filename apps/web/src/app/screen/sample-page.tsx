import { AskButton } from '@/app/_home/follow';
import { termix } from '@/cases/termix-on-chain';
import { WalletChip } from '@/components/evidence/WalletChip';
import { dollars } from '@/lib/money';
import { FULL_CHECK_TERMS } from '@/lib/siteCopy';
import { BadList } from './bad-list';
import { SamplePdfLink } from './sample-pdf-link';
import { WinnersSheet } from './winners-sheet';
import './sample-page.css';

// The page a customer gets, filled in with a payout anyone can look up (src/cases/bankr-season-2.ts). It is a list
// that came back mostly clean, because most of them do. The bad one after it is the TermiX decode's.

const { flow, linked } = termix;

/** When a watcher would have written: as the last of the burst arrived. */
const alertAt = new Date(flow.outAt).toLocaleString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function SamplePage() {
  return (
    <section id="sample" className="sample" aria-labelledby="sample-title">
      <h2 id="sample-title" className="press-display">
        Here&apos;s what you get
      </h2>
      <p className="sample-lead">
        A real check of a real payout: the winners of Bankr&apos;s second rewards season. We picked it ourselves, from public
        data. Bankr didn&apos;t order it. Yours goes only to you.
      </p>

      <WinnersSheet />

      <p className="sample-after">
        A page like this is free the first time: how many wallets are linked, and the clearest groups wallet by wallet. The
        full check adds a file with every wallet, its group, the transactions behind each link and a sanctions check.
      </p>
      <p className="sample-after">
        Someone else decides? <SamplePdfLink />
      </p>

      <div className="offers">
        <section>
          <h3 className="press-display">Get the full check</h3>
          <p>
            Every wallet on your list with its group, the transactions behind each link, and any wallet on the US
            sanctions list (OFAC). It is {FULL_CHECK_TERMS}, paid on delivery.
          </p>
          <AskButton placement="offer" form="#ask" wish="full">
            Ask for the full check
          </AskButton>
        </section>
        <section>
          <h3 className="press-display">After your payout</h3>
          <p>
            Linked wallets often show themselves once they are paid: the money is pooled in one address, sold, or
            bridged out. We don&apos;t watch lists automatically yet. If you want yours watched, ask, and we will tell
            you what we can do and what it costs.
          </p>
          <div className="offer-alert">
            <span>
              What {linked.wallets} wallets did on TermiX, a marketplace for AI agents, {alertAt} UTC
            </span>
            <p>
              {linked.ties.sameCashOut} of them sent {dollars(flow.outUsd)} to one address, within {flow.outSeconds} seconds.{' '}
              <WalletChip value={flow.to.address} chain={flow.to.chain} digits={flow.to.digits} />
            </p>
          </div>
          <AskButton placement="offer" form="#ask" wish="watch" className="press-btn press-btn--ghost">
            Ask about monitoring
          </AskButton>
        </section>
      </div>

      <BadList />
    </section>
  );
}
