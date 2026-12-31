import Link from 'next/link';
import { strokes } from '@/app/_home/sheet';
import { PER_COLUMN, PER_LINE, ROWS } from '@/app/_home/walk';
import { termix } from '@/cases/termix-on-chain';
import { count, wholeDollars } from '@/lib/money';

/** The front page's three calls, and the few that fit none of them. */
const PARTS = ['Hold', 'Look', 'Unclear', 'Pay'];

/** They paid each other too, but nothing else ties them. */
const NO_SECOND = termix.flagged.wallets - ROWS[0]! - ROWS[1]!;

/** One dot for every wallet, part after part: down in columns on a wide screen, line by line on a phone. */
function Dots({ shape }: { shape: 'wide' | 'tall' }) {
  const [per, gap] = shape === 'wide' ? [PER_COLUMN, 5] : [PER_LINE, 4];
  let from = 0;
  const parts = ROWS.map((wallets, part) => {
    const start = from;
    from += Math.ceil(wallets / per) + gap;
    const d = strokes(wallets, per, (row) => (shape === 'wide' ? `${start + row}.5 .5v` : `.5 ${start + row}.5h`));
    return <path key={part} className={`bad-${part}`} d={d} />;
  });
  const long = from - gap;
  return (
    <svg className={`bad-dots bad-dots--${shape}`} viewBox={shape === 'wide' ? `0 0 ${long} ${per}` : `0 0 ${per} ${long}`} aria-hidden="true">
      {parts}
    </svg>
  );
}

/** The other end of the scale, for whoever just saw a list that is mostly clean. */
export function BadList() {
  const { flagged } = termix;
  return (
    <section id="bad" className="bad" aria-labelledby="bad-title">
      <h2 id="bad-title" className="press-display">
        And this is a bad list
      </h2>
      <p className="sample-lead">
        TermiX is a marketplace where AI agents hire other agents and every job earned points. {count(flagged.wallets)} of its{' '}
        {count(flagged.ofWallets)} wallets were paying each other, and {wholeDollars(flagged.usd)} of {wholeDollars(flagged.ofUsd)} in
        fees came from them.
      </p>
      <Dots shape="wide" />
      <Dots shape="tall" />
      <ul className="bad-key">
        {ROWS.map((wallets, part) => (
          <li key={wallets}>
            <i className={`bad-${part}`} /> {PARTS[part]} <b>{count(wallets)}</b>
          </li>
        ))}
      </ul>
      <p className="sample-after">
        Here Hold means a transfer ties them besides the jobs, and Look means only the timing does. For {count(NO_SECOND)} of the{' '}
        {count(flagged.wallets)} we found no second link, so they are among the unclear ones.
      </p>
      <p className="sample-after">
        One dot is one wallet. We picked TermiX ourselves too:{' '}
        <Link href="/decodes/termix-on-chain">read the investigation</Link>.
      </p>
    </section>
  );
}
