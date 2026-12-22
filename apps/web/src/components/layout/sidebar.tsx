'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Account } from './account';
import { LiveNote } from './live-note';

const navItems = [
  { label: 'Overview', href: '/overview' },
  { label: 'Agents', href: '/agents' },
  { label: 'Transactions', href: '/transactions' },
  { label: 'Alerts', href: '/alerts' },
  { label: 'Settings', href: '/settings' },
];

const publicNavItems = [
  { label: 'Check a payout list', href: '/#ask' },
  { label: 'Check one wallet', href: '/#check' },
  { label: 'Findings', href: '/decodes' },
  { label: 'Observatory', href: '/base' },
  { label: 'Docs', href: '/docs' },
];

/** The menu hangs on the thread: it runs down the side and is tied at the page you are on. */
function Menu({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();

  return (
    <>
      <Link href="/" onClick={onNavigate} className="app-name">
        ChainWard<i>.ai</i>
      </Link>

      <nav className="app-nav" aria-label="Your account">
        {navItems.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={pathname.startsWith(item.href) ? 'page' : undefined}
          >
            {item.label}
          </Link>
        ))}
        <Link href="/agents?register=true" onClick={onNavigate} className="v2-btn v2-btn-primary v2-btn-size-sm app-add">
          Add an agent
        </Link>
      </nav>

      <nav className="app-nav app-nav--quiet" aria-label="The public site">
        {publicNavItems.map((item) => (
          <Link key={item.href} href={item.href} onClick={onNavigate}>
            {item.label}
          </Link>
        ))}
      </nav>

      <div className="app-foot">
        <LiveNote />
        <Account />
      </div>
    </>
  );
}

export function Sidebar() {
  return (
    <aside className="app-side">
      <Menu />
    </aside>
  );
}

export function MobileDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  return (
    <div className={`app-drawer${open ? ' app-drawer--open' : ''}`} id="app-menu" inert={!open}>
      <div className="app-drawer-shade" onClick={onClose} aria-hidden="true" />
      <aside className="app-side">
        <Menu onNavigate={onClose} />
      </aside>
    </div>
  );
}

export function useMobileSidebar() {
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => setOpen((v) => !v), []);
  const close = useCallback(() => setOpen(false), []);
  return { open, toggle, close };
}
