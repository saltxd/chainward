import Link from 'next/link';
import { Fragment, type CSSProperties } from 'react';
import { SAMPLE_SPLIT } from '../screen/sample';
import { Ties } from './ties';
import { PER_COLUMN, PER_LINE, ROWS } from './walk';

/** What the page a customer gets says about each part of the TermiX list. The fees are the decode's. */
const CALLS = [
  {
    call: 'hold',
    word: 'Hold',
    part: 0,
    says: 'paid each other for jobs, and a direct transfer links them too.',
    fees: '$137,159',
    todo: 'Leave them out until you have checked them.',
  },
  {
    call: 'look',
    word: 'Look',
    part: 1,
    says: 'also paid each other for jobs. Beyond that the link is only suspected, by timing: the same burst of money, or hired minutes after signing up.',
    fees: '$364,556',
    todo: 'Go through them before you decide.',
    more: { part: 2, says: 'more are unclear: 550 fit only part of the pattern, and for 61 of the 18,862 we found no second link.', fees: '$3,858' },
  },
  { call: 'pay', word: 'Pay', part: 3, says: 'look like ordinary users.', fees: '$1,991', todo: 'Pay them.' },
];

/** The amount and what it is stay on one line. */
const Fees = ({ paid }: { paid: string }) => <span className="nb">{paid} in fees.</span>;

/** A stroke for each line or column, dashed into one dot per wallet. The last one is as long as the count needs. */
const strokes = (wallets: number, per: number, start: (row: number) => string) =>
  Array.from({ length: Math.ceil(wallets / per) }, (_, row) => `M${start(row)}${Math.min(per, wallets - row * per) - 1}.01`).join('');

/**
 * One dot for every wallet, on the grid the live dots land on (walk.ts): line by line, or column by column. Only the
 * styles know which one fits, so both are here. A repeated background would be lighter, but Safari rounds it to whole
 * pixels and then shows too many dots or too few.
 */
function Crowd({ part }: { part: number }) {
  const wallets = ROWS[part]!;
  const [lines, columns] = [PER_LINE, PER_COLUMN].map((per) => Math.ceil(wallets / per)) as [number, number];
  return (
    <span className={`crowd crowd--${part}`} style={{ '--lines': lines, '--columns': columns } as CSSProperties} aria-hidden="true">
      <svg className="crowd-lines" viewBox={`0 0 ${PER_LINE} ${lines}`} aria-hidden="true">
        <path d={strokes(wallets, PER_LINE, (row) => `.5 ${row}.5h`)} />
      </svg>
      <svg className="crowd-columns" viewBox={`0 0 ${columns} ${PER_COLUMN}`} aria-hidden="true">
        <path d={strokes(wallets, PER_COLUMN, (row) => `${row}.5 .5v`)} />
      </svg>
    </span>
  );
}

/** The page a customer gets back, filled with the wallets of a published investigation. */
export function Sheet() {
  return (
    <article className="paysheet" aria-label="Sample payout day sheet">
      <header className="paysheet-bar">
        <b>Payout day sheet</b>
        <span>Sample: TermiX, public data. 19,900 wallets, July 3 to September 29, 2026. One dot is one wallet.</span>
      </header>
      <p className="paysheet-verdict rv">
        <em>$503,066</em> of $507,564 in fees came from wallets paying each other.
      </p>
      <div className="calls">
        {CALLS.map(({ call, word, part, says, fees, todo, more }) => (
          <section key={call} className={`call call--${call}`}>
            <h3>
              <span>{word}</span> <b>{SAMPLE_SPLIT[part]!.wallets}</b>
            </h3>
            <Crowd part={part} />
            <div className="call-says">
              <p>
                {says} <Fees paid={fees} />
              </p>
              <p className="call-do">{todo}</p>
            </div>
            {more && (
              <Fragment>
                <p className="call-more">
                  <b>{SAMPLE_SPLIT[more.part]!.wallets}</b> {more.says} <Fees paid={more.fees} />
                </p>
                <Crowd part={more.part} />
              </Fragment>
            )}
          </section>
        ))}
      </div>
      <Ties />
      <footer className="rv">
        From our published investigation. Yours goes only to you. <Link href="/screen#sample">See the whole sample</Link>
      </footer>
    </article>
  );
}
