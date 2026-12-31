'use client';

import type { MouseEvent } from 'react';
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
export function AskLink({
  placement,
  className,
  children,
}: {
  placement: 'sheet' | 'yours';
  className?: string;
  children: string;
}) {
  return (
    <a className={className} href="#ask" onClick={(e) => askBelow(e, placement)}>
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
