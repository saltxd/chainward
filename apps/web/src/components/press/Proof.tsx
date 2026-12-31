import Link from 'next/link';
import { getAllDecodes } from '@/lib/decodes';
import { count } from '@/lib/money';
import { FULL_CHECK_PRICE } from '@/lib/siteCopy';

/**
 * Who sees it, right under the form. "Private" is about the results: a list passes through other
 * companies' tools, so the note leads to the page that names them.
 */
export function PrivateNote() {
  return (
    <div className="ask-private">
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M4.5 9h11v8h-11zM7 9V6a3 3 0 0 1 6 0v3M10 12v2" />
      </svg>
      <p>
        <b>Private: the results go only to you.</b> We don&apos;t publish or sell your list, your project&apos;s name or
        what we find. No keys, and you don&apos;t have to connect a wallet.{' '}
        <Link href="/privacy" prefetch={false}>
          What we keep, and who handles it
        </Link>
      </p>
    </div>
  );
}

/** What a careful visitor wants to know before typing in a project's name. */
export function AskTerms() {
  return (
    <ul className="ask-terms">
      <li>First check free</li>
      <li>No account, no token</li>
      <li>Then {FULL_CHECK_PRICE} for the full check</li>
    </ul>
  );
}

/** The newest findings beside the ask: someone is at work here, and it can all be checked. */
export function RecentFindings({ except, take = 3 }: { except?: string; take?: number }) {
  const all = getAllDecodes();
  return (
    <div className="recent">
      <p className="recent-count">
        <Link href="/decodes">{count(all.length)} findings published</Link>, all free to read. The latest:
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
