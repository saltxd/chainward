'use client';

import { useEffect, useState, type MouseEvent } from 'react';
import { track } from '@/lib/track';

/** Takes a click on a link to the form straight into its first field. */
export function askBelow(e: MouseEvent, placement: 'home' | 'decode' | 'yours' | 'sheet', form = '#ask') {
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

/**
 * The ask, within reach while the reader is between the top of the page and the
 * form at its end. Leads to that form, ready to type in.
 */
export function Follow({
  placement = 'home',
  top = '.hero-copy',
  form = '#ask',
  children = 'Get a free check',
}: {
  placement?: 'home' | 'decode';
  /** What has to leave the screen before the button shows. */
  top?: string;
  form?: string;
  children?: string;
}) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    // Also out of the way while the same button stands in the page.
    const forms = [
      document.querySelector(top),
      document.querySelector('.give-go'),
      document.querySelector(form),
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
  }, [top, form]);

  return (
    <div className={`follow follow--${placement}${shown ? ' follow--on' : ''}`} aria-hidden={!shown}>
      <a
        href={form}
        tabIndex={shown ? undefined : -1}
        onClick={(e) => askBelow(e, placement, form)}
      >
        {children}
      </a>
    </div>
  );
}
