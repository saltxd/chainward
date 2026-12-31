/** The adapter DefiLlama merged. */
const DEFILLAMA_ADAPTER = 'https://github.com/DefiLlama/dimension-adapters/pull/9906';

/**
 * Outside proof on the homepage: who uses or cites the work. Every line links to
 * something a reader can check; nothing here implies an endorsement we can't show
 * (no logos, no "as seen on"). Where the paid checks are listed is on /docs: it
 * says nothing to someone about to pay out an airdrop.
 */
const ITEMS: { lead: string; href: string; rest: string }[] = [
  {
    lead: 'DefiLlama',
    href: DEFILLAMA_ADAPTER,
    rest: ", the public tracker of crypto projects, counts one project's fees with code we wrote.",
  },
  {
    lead: 'SmartFlow Observatory',
    href: 'https://smartflowproai.substack.com/p/the-spread-by-seller-stack',
    rest: ', a weekly on AI agent payments, cited our count of x402 payments on Base.',
  },
];

export function OnTheRecord() {
  return (
    <div className="otr">
      <span className="press-label otr-label">On the record</span>
      <ul className="otr-list">
        {ITEMS.map((i) => (
          <li key={i.href}>
            <a href={i.href} className="press-link" target="_blank" rel="noopener noreferrer">
              {i.lead}
            </a>
            {i.rest}
          </li>
        ))}
      </ul>
      <style>{`
        .otr { margin-top: 30px; padding-top: 18px; border-top: 1px solid var(--rule); }
        .otr-label { display: block; margin-bottom: 10px; }
        .otr-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
        .otr-list li { font-size: 16px; line-height: 1.5; color: var(--ink-soft); max-width: 46em; }
      `}</style>
    </div>
  );
}
