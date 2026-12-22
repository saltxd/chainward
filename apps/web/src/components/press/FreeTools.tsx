import Link from 'next/link';

/** The free ways in, under decodes and reports. A page that already carries the list form leaves that one out. */
export function FreeTools({ list = true }: { list?: boolean }) {
  return (
    <aside className="free-tools" aria-label="Free tools">
      <span className="press-label">Free tools</span>
      <div className="free-tools-row">
        <p>
          About to buy a new Base token? The rug check shows who launched it and what the launch wallet did next.{' '}
          <Link href="/rugcheck" className="press-link">
            Run a rug check →
          </Link>
        </p>
        <p>
          Screening wallets from your own code? The wallet screening API is free for 1,000 lookups a month.{' '}
          <Link href="/wallet-api" className="press-link">
            Get a free key →
          </Link>
        </p>
        {list && (
          <p>
            Paying rewards or an airdrop to a list of wallets? Send us the list first; the first check is free.{' '}
          <Link href="/screen" className="press-link">
            Screen a list →
          </Link>
        </p>
        )}
      </div>
      <style>{`
        .free-tools {
          margin-top: 44px;
          padding-top: 22px;
          border-top: 1px solid var(--rule);
        }
        .free-tools-row {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
          gap: 12px 28px;
          margin-top: 10px;
        }
        .free-tools-row p {
          margin: 0;
          font-size: 16px;
          line-height: 1.5;
        }
      `}</style>
    </aside>
  );
}
