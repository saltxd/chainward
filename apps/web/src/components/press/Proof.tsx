import Link from 'next/link';
import { getAllDecodes } from '@/lib/decodes';
import { count } from '@/lib/money';

/** What a careful visitor wants to know before typing in a project's name. */
export function AskTerms() {
  return (
    <ul className="ask-terms">
      <li>First check free</li>
      <li>No account, no token</li>
      <li>One fixed price after that</li>
      <li>We don&apos;t publish or sell your list</li>
    </ul>
  );
}

/** The newest findings beside the ask: someone is at work here, and it can all be checked. */
export function RecentFindings({ except, take = 3 }: { except?: string; take?: number }) {
  const all = getAllDecodes();
  return (
    <div className="recent">
      <p className="recent-count">
        <Link href="/decodes">{count(all.length)} findings published</Link>, each with its transactions. The latest:
      </p>
      <ul>
        {all
          .filter((d) => d.slug !== except)
          .slice(0, take)
          .map((d) => (
            <li key={d.slug}>
              <Link href={`/decodes/${d.slug}`}>{d.title}</Link>
              <time dateTime={new Date(d.date).toISOString().slice(0, 10)}>
                {new Date(d.date).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })}
              </time>
            </li>
          ))}
      </ul>
    </div>
  );
}
