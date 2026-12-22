'use client';

import { useEffect, useState } from 'react';
import { track } from '@/lib/track';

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
    const forms = [document.querySelector(top), document.querySelector(form)].filter((el) => el !== null);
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
        onClick={(e) => {
          const field = document.querySelector<HTMLInputElement>(`${form} input[name=program]`);
          if (!field) return; // sent already: the link still leads to the answer
          e.preventDefault();
          track('ask_follow', { placement });
          field.scrollIntoView({ block: 'center', behavior: 'instant' });
          field.focus({ preventScroll: true });
        }}
      >
        {children}
      </a>
    </div>
  );
}
