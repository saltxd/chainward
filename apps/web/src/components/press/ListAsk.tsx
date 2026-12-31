import Link from 'next/link';
import { AskForm } from '@/app/_home/ask-form';
import { AskTerms, PrivateNote, RecentFindings } from './Proof';

/** The free first check, offered to a reader who has just seen what one finds. */
export function ListAsk({ slug, recent = true }: { slug?: string; recent?: boolean }) {
  return (
    <section id="list-ask" className="list-ask" aria-labelledby="list-ask-title">
      <h2 id="list-ask-title" className="press-display">
        Paying out a list? <span>We check the first one free.</span>
      </h2>
      <p>
        Rewards, contests, airdrops, grants. Name the project, and before the money goes out you see which wallets on
        the list are linked, and the transactions that tie them together.
      </p>
      <AskForm placement="decode" />
      <PrivateNote />
      <AskTerms />
      {recent && <RecentFindings except={slug} />}
      <p className="list-ask-else">
        One wallet instead?{' '}
        <Link href="/request-brief" prefetch={false}>
          Order a brief on it
        </Link>
        .
      </p>
    </section>
  );
}

/** The same offer at the end of a page that is not an investigation. */
export function PageAsk() {
  return (
    <div className="page-ask press-measure">
      <ListAsk />
    </div>
  );
}
