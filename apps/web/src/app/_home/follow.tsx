'use client';

import { useEffect, useState } from 'react';
import { track } from '@/lib/track';

/** The ask, within reach while neither form is on the screen. Leads to the closing form, ready to type in. */
export function Follow() {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const forms = [document.querySelector('.hero-copy'), document.getElementById('ask')].filter((el) => el !== null);
    const visible = new Set<Element>();
    const seen = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) visible.add(e.target);
        else visible.delete(e.target);
      }
      // Not over the free tools below the closing form, and never to someone who has already asked.
      const past = (forms.at(-1)?.getBoundingClientRect().bottom ?? 0) < 0;
      setShown(visible.size === 0 && !past && !document.querySelector('.ask-done'));
    });
    forms.forEach((el) => seen.observe(el));
    return () => seen.disconnect();
  }, []);

  return (
    <div className={`follow${shown ? ' follow--on' : ''}`} aria-hidden={!shown}>
      <a
        href="#ask"
        tabIndex={shown ? undefined : -1}
        onClick={(e) => {
          const field = document.querySelector<HTMLInputElement>('#ask input[name=program]');
          if (!field) return; // sent already: the link still leads to the answer
          e.preventDefault();
          track('ask_follow');
          field.scrollIntoView({ block: 'center', behavior: 'instant' });
          field.focus({ preventScroll: true });
        }}
      >
        Check it free
      </a>
    </div>
  );
}
