import Link from 'next/link';
import { AskButton } from '@/app/_home/follow';
import { MastheadAccount } from './MastheadAccount';
import { publicLinkPrefetch } from '@/lib/walletRoutes';

export interface MastLink {
  href: string;
  label: string;
  external?: boolean;
  /** Hide on narrow phones (nav collapses to nameplate + a couple links). */
  hideOnMobile?: boolean;
  /** The one action: a button at the end of the menu, on a header that stays in view. */
  main?: boolean;
}

const DEFAULT_LINKS: MastLink[] = [
  { href: '/decodes', label: 'Findings' },
  { href: '/reports', label: 'Reports', hideOnMobile: true },
  { href: '/base', label: 'Observatory', hideOnMobile: true },
  { href: '/docs', label: 'Docs', hideOnMobile: true },
  { href: '/screen#ask', label: 'Get a free check', main: true },
];

interface MastheadProps {
  links?: MastLink[];
  brandHref?: string;
  /** The form on this page, when there is one: the button leads there instead of to /screen. */
  ask?: string;
  /** Where the page has its own button to press (checkout, sign-in): no second one in the header. */
  plain?: boolean;
}

/** The name and the menu at the top of every public page. */
export function Masthead({ links = DEFAULT_LINKS, brandHref = '/', ask, plain }: MastheadProps) {
  const main = plain ? undefined : links.find((l) => l.main);
  return (
    <header className={main || ask ? 'ph-mast ph-mast--ask' : 'ph-mast'}>
      <div className="ph-mast-row">
        <Link href={brandHref} className="ph-name" aria-label="ChainWard.ai, home">
          ChainWard<span className="ph-name-tld">.ai</span>
        </Link>
        <nav className="ph-nav" aria-label="Primary">
          {links.filter((l) => !l.main).map((l) =>
            l.external ? (
              <a
                key={l.href}
                href={l.href}
                target="_blank"
                rel="noopener noreferrer"
                className={l.hideOnMobile ? 'ph-nav-hide' : undefined}
              >
                {l.label}
              </a>
            ) : (
              <Link
                key={l.href}
                href={l.href}
                prefetch={publicLinkPrefetch(l.href)}
                className={l.hideOnMobile ? 'ph-nav-hide' : undefined}
              >
                {l.label}
              </Link>
            ),
          )}
          <MastheadAccount />
          {ask ? (
            <AskButton placement="header" form={ask} className="ph-ask" />
          ) : (
            main && (
              <Link href={main.href} prefetch={false} className="ph-ask">
                {main.label}
              </Link>
            )
          )}
        </nav>
      </div>
    </header>
  );
}
