import Link from 'next/link';

/** The paid service, offered to signed-in people who pay others. */
export function PayoutOffer() {
  return (
    <section className="offer">
      <div>
        <h2 className="display">Do you pay out to a list of wallets?</h2>
        <p>
          Rewards, contests, airdrops, grants. Send us the list before the money goes out and we show you
          which wallets look like the same person. The first check is free.
        </p>
      </div>
      <Link href="/#ask" className="v2-btn v2-btn-ghost v2-btn-size-md">
        Check a payout list
      </Link>
    </section>
  );
}
