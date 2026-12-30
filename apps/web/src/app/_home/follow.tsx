'use client';

import { useEffect, useState, type MouseEvent } from 'react';
import { track } from '@/lib/track';
import { setWish, type Wish } from './asked';

/** Takes a click on a link to the form straight into its first field. */
export function askBelow(e: MouseEvent, placement: 'home' | 'decode' | 'yours' | 'sheet' | 'header' | 'offer', form = '#ask') {
  const field = document.querySelector<HTMLInputElement>(`${form} input[name=program]`);
  if (!field) return; // sent already: the link still leads to the answer
  e.preventDefault();
  track('ask_follow', { placement });
  field.scrollIntoView({ block: 'center', behavior: 'instant' });
  field.focus({ preventScroll: true });
}

/** A link to the form in the middle of the page, ready to type in. */
export function AskLink({ className, children }: { className?: string; children: string }) {
  return (
    <a className={className} href="#ask" onClick={(e) => askBelow(e, 'sheet')}>
      {children}
    </a>
  );
}

/** The one action, from anywhere: to the form on this page, or to the one on /screen. */
export function AskButton({
  placement,
  form = '#list-ask',
  wish,
  className = 'press-btn',
  children = 'Get a free check',
}: {
  placement: 'header' | 'offer' | 'decode';
  form?: string;
  /** What else they asked about; the form repeats it. */
  wish?: Wish;
  className?: string;
  children?: string;
}) {
  return (
    <a
      className={className}
      href={form.startsWith('#') ? form : '/screen#ask'}
      onClick={(e) => {
        if (wish) setWish(wish);
        askBelow(e, placement, form);
      }}
    >
      {children}
    </a>
  );
}

/**
 * The ask, within reach while the reader is between the top of the page and the
 * form at its end. Leads to that form, ready to type in.
 */
export function Follow() {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    // Also out of the way while the same button stands in the page.
    const forms = [
      document.querySelector('.hero-copy'),
      document.querySelector('.give-go'),
      document.querySelector('#ask'),
    ].filter((el) => el !== null);
    const visible = new Set<Element>();
    const seen = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) visible.add(e.target);
        else visible.delete(e.target);
      }
      // Not below the form, and never to someone who has already asked.
      const past = (forms.at(-1)?.getBoundingClientRect().bottom ?? 0) < 0;
      setShown(visible.size === 0 && !past && !document.querySelector('.ask-done'));
    });
    forms.forEach((el) => seen.observe(el));
    return () => seen.disconnect();
  }, []);

  return (
    <div className={`follow follow--home${shown ? ' follow--on' : ''}`} aria-hidden={!shown}>
      <a href="#ask" tabIndex={shown ? undefined : -1} onClick={(e) => askBelow(e, 'home')}>
        Get a free check
      </a>
    </div>
  );
}
