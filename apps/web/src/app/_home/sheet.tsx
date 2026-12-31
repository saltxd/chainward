'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { SAMPLE_SPLIT } from '../screen/sample';

type Call = 'hold' | 'look' | 'pay';

/** What we say about each part of the TermiX list (SAMPLE_SPLIT, in its order). */
const SAYS = [
  'paid each other for jobs, and also sent money straight across.',
  'linked by timing only: same burst of money, or hired minutes after signing up.',
  'unclear.',
  'look like ordinary users.',
];
const PARTS = SAMPLE_SPLIT.map((part, i) => ({ ...part, says: SAYS[i]! }));

const CALLS: { call: Call; word: string; todo: string }[] = [
  { call: 'hold', word: 'HOLD', todo: 'Hold, and check them when they claim.' },
  { call: 'look', word: 'LOOK', todo: 'Look through them before you decide.' },
  { call: 'pay', word: 'PAY', todo: 'Pay them.' },
];

/** One dot for every hundred wallets or so. */
const DOTS = PARTS.flatMap(({ wallets, tone }, part) =>
  Array.from({ length: Math.round(Number(wallets.replace(',', '')) / 100) }, () => ({ call: tone, part })),
);

/** The page a customer gets back, filled with the wallets of a published investigation. */
export function Sheet({ children }: { children: ReactNode }) {
  const [picked, setPicked] = useState<Call | null>(null);
  return (
    <article className="paysheet" aria-label="Sample payout day sheet">
      <header>
        <b>Payout day sheet</b>
        <span>Sample: TermiX, public data</span>
      </header>
      <p className="paysheet-about">
        <b>19,900 wallets</b> on Base and BNB Chain
        <br />
        July 3 to September 29, 2026
      </p>
      <div className={picked ? 'dots dots--picked' : 'dots'} aria-hidden="true">
        {DOTS.map(({ call, part }, i) => (
          <i key={i} className={`dot-${part}${picked === call ? ' lit' : ''}`} style={{ '--i': i } as React.CSSProperties} />
        ))}
      </div>
      <p className="dots-note">
        One dot is about 100 wallets. <span className="with-script">Pick a row.</span>
      </p>
      {CALLS.map(({ call, word, todo }) => (
        <button
          key={call}
          type="button"
          className={`call call--${call}`}
          aria-pressed={picked === call}
          onClick={() => setPicked(picked === call ? null : call)}
        >
          <b>{word}</b>
          {PARTS.filter((p) => p.tone === call).map((p) => (
            <span key={p.wallets} className="call-line">
              <b>{p.wallets}</b> <span>{p.says}</span>
            </span>
          ))}
          <span className="call-do">{todo}</span>
        </button>
      ))}
      {children}
      <footer>
        From our published investigation. Yours goes only to you. <Link href="/screen#sample">See the whole sample</Link>
      </footer>
    </article>
  );
}
