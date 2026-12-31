'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { MastheadAccount } from '@/components/press/MastheadAccount';
import { getAsked, onAsked } from './asked';
import { askBelow } from './follow';

const LINKS = [
  { href: '/decodes', label: 'Findings', says: 'What we found, in public' },
  { href: '/check', label: 'Check a wallet', says: 'One address, free' },
  { href: '/screen#sample', label: 'Sample result', says: 'The page you get' },
];

/** The ChainWard mark: a ring that doesn't close, and the one that is let in. */
function Name() {
  return (
    <>
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M19.2 7.1A8.8 8.8 0 1 0 19.2 16.9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="20.6" cy="12" r="1.9" fill="var(--blue)" />
      </svg>
      <span className="bar-word">ChainWard</span>
    </>
  );
}

function useScrolled(): boolean {
  return useSyncExternalStore(
    (changed) => {
      window.addEventListener('scroll', changed, { passive: true });
      return () => window.removeEventListener('scroll', changed);
    },
    () => window.scrollY > 12,
    () => false,
  );
}

/**
 * Where the header leaves the ask to the page: on the first screen and in the case until they are half
 * gone, beside the same button in the page, and from the form at the end on.
 */
const ASKED_THERE: [selector: string, rootMargin: string][] = [
  ['.hero', '-55% 0px 0px 0px'],
  ['.case', '-55% 0px 0px 0px'],
  ['.get-go', '0px'],
  ['#ask', '0px 0px -30% 0px'],
  ['.ph-colophon', '0px'],
];

function useAskInBar(): boolean {
  const [between, setBetween] = useState(false);
  const asked = useSyncExternalStore(onAsked, getAsked, () => null);
  useEffect(() => {
    // Everything counts as in view until its watcher has said otherwise.
    const inView = new Set(ASKED_THERE.map(([selector]) => selector));
    const watchers = ASKED_THERE.map(([selector, rootMargin]) => {
      const seen = new IntersectionObserver(
        (entries) => {
          if (entries.at(-1)?.isIntersecting) inView.add(selector);
          else inView.delete(selector);
          setBetween(inView.size === 0);
        },
        { rootMargin },
      );
      const el = document.querySelector(selector);
      if (el) seen.observe(el);
      else inView.delete(selector);
      return seen;
    });
    return () => watchers.forEach((seen) => seen.disconnect());
  }, []);
  return between && !asked;
}

/** The home page's header. It stays in view, and between the two forms it holds the ask. */
export function HomeHeader() {
  const menu = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const scrolled = useScrolled();
  const asks = useAskInBar();

  const show = () => {
    menu.current?.showModal();
    menu.current?.focus(); // the menu itself, so the first link doesn't look chosen
    setOpen(true);
  };
  // The menu belongs to narrow windows: a phone that is unfolded or turned may outgrow it.
  useEffect(() => {
    if (!open) return;
    const close = () => {
      if (window.getComputedStyle(document.querySelector('.bar-menu')!).display === 'none') menu.current?.close();
    };
    window.addEventListener('resize', close);
    return () => window.removeEventListener('resize', close);
  }, [open]);

  return (
    <>
      <a className="skip" href="#ask">
        Skip to the form
      </a>
      <header className={`bar${scrolled ? ' bar--solid' : ''}${asks ? ' bar--asks' : ''}`}>
        <Link href="/" className="bar-name" aria-label="ChainWard, home">
          <Name />
        </Link>
        <nav className="bar-nav" aria-label="Main">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href}>
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="bar-acts">
          <MastheadAccount className="bar-wallet" />
          <a
            className="bar-ask"
            href="#ask"
            tabIndex={asks ? undefined : -1}
            aria-hidden={!asks}
            onClick={(e) => askBelow(e, 'home')}
          >
            Get a free check
          </a>
        </div>
        <button type="button" className="bar-menu" aria-haspopup="dialog" aria-expanded={open} aria-label="Menu" onClick={show}>
          <span />
        </button>
      </header>
      <dialog
        ref={menu}
        className="menu"
        aria-label="Menu"
        tabIndex={-1}
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <div className="menu-head">
          <span>
            <Name />
          </span>
          <button type="button" className="menu-close" aria-label="Close menu" onClick={() => menu.current?.close()}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
              <path d="M3 3l12 12M15 3L3 15" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} className="menu-link">
            {l.label} <small>{l.says}</small>
          </Link>
        ))}
        <MastheadAccount className="big big--main" />
      </dialog>
    </>
  );
}
