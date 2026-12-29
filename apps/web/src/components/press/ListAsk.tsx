import Link from 'next/link';
import { AskForm } from '@/app/_home/ask-form';

/** The free first check, offered to a reader who has just seen what one finds. */
export function ListAsk() {
  return (
    <section id="list-ask" className="list-ask" aria-labelledby="list-ask-title">
      <h2 id="list-ask-title" className="press-display">
        Paying out to a list of wallets?
      </h2>
      <p>
        Rewards, contests, airdrops, grants. Before the money goes out, we check which wallets on your list are linked.
        The first check is free, and we never publish it.
      </p>
      <AskForm placement="decode" />
      <p className="list-ask-else">
        One wallet instead?{' '}
        <Link href="/request-brief" prefetch={false}>
          Order a brief on it
        </Link>
        .
      </p>
      <style>{`
        .list-ask {
          padding: 40px 0 8px;
          border-top: 1.5px solid var(--thread);
        }
        .list-ask h2 {
          margin: 0;
          font-size: clamp(30px, 4.4vw, 44px);
        }
        .list-ask > p {
          margin: 16px 0 28px;
          max-width: 34em;
          color: var(--ink-soft);
          font-size: 19px;
          line-height: 1.5;
        }
        .list-ask > .list-ask-else {
          margin: 24px 0 0;
          color: var(--ink-faint);
          font-size: 17px;
        }
        .list-ask-else a {
          color: var(--ink-soft);
          text-decoration-color: var(--rule-strong);
          text-underline-offset: 3px;
        }
        .list-ask-else a:hover {
          color: var(--oxblood);
        }
      `}</style>
    </section>
  );
}
