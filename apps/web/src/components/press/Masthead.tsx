import Link from 'next/link';
import { MastheadAccount } from './MastheadAccount';
import { publicLinkPrefetch } from '@/lib/walletRoutes';

export interface MastLink {
  href: string;
  label: string;
  external?: boolean;
  /** Hide on narrow phones (nav collapses to nameplate + a couple links). */
  hideOnMobile?: boolean;
  /** The one link we most want pressed. */
  main?: boolean;
}

const DEFAULT_LINKS: MastLink[] = [
  { href: '/decodes', label: 'Findings' },
  { href: '/reports', label: 'Reports', hideOnMobile: true },
  { href: '/base', label: 'Observatory', hideOnMobile: true },
  { href: '/docs', label: 'Docs', hideOnMobile: true },
  { href: '/screen', label: 'Check your list', main: true },
];

interface MastheadProps {
  links?: MastLink[];
  brandHref?: string;
}

/** The name and the menu at the top of every public page. */
export function Masthead({ links = DEFAULT_LINKS, brandHref = '/' }: MastheadProps) {
  return (
    <header className="ph-mast">
      <div className="ph-mast-row">
        <Link href={brandHref} className="ph-name" aria-label="ChainWard.ai, home">
          ChainWard<span className="ph-name-tld">.ai</span>
        </Link>
        <nav className="ph-nav" aria-label="Primary">
          {links.map((l) =>
            l.external ? (
              <a
                key={l.href}
                href={l.href}
                target="_blank"
                rel="noopener noreferrer"
                className={l.hideOnMobile ? 'ph-nav-hide' : l.main ? 'ph-nav-main' : undefined}
              >
                {l.label}
              </a>
            ) : (
              <Link
                key={l.href}
                href={l.href}
                prefetch={publicLinkPrefetch(l.href)}
                className={l.hideOnMobile ? 'ph-nav-hide' : l.main ? 'ph-nav-main' : undefined}
              >
                {l.label}
              </Link>
            ),
          )}
          <MastheadAccount />
        </nav>
      </div>
    </header>
  );
}
