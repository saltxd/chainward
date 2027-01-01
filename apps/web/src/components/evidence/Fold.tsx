'use client';

import { useId, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';

/**
 * The beginning of a long drawing, and all of it at one click. It is folded by evidence.css and only where scripts run, so a
 * reader without them gets all of it, and so does a printer.
 */
export function Fold({ more, less, children }: { more: string; less: string; children: ReactNode }) {
  const id = useId();
  const fold = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const turn = (e: MouseEvent<HTMLButtonElement>) => {
    // A click on the drawing around it opens the large view.
    e.stopPropagation();
    // Opened, the drawing stays where it is and grows downwards. Folded again, the button stays under the finger.
    const still = open ? e.currentTarget : fold.current!;
    const before = still.getBoundingClientRect().top;
    const page = document.documentElement;
    // Chrome would hold on to what stands below it, and carry the reader past the drawing.
    page.style.overflowAnchor = 'none';
    flushSync(() => setOpen(!open));
    window.scrollBy({ top: still.getBoundingClientRect().top - before, behavior: 'instant' });
    requestAnimationFrame(() => requestAnimationFrame(() => page.style.removeProperty('overflow-anchor')));
  };

  return (
    <div className="fold" ref={fold} data-open={open || undefined}>
      <div className="fold-in" id={id}>
        {children}
      </div>
      <div className="fold-go">
        <button type="button" aria-expanded={open} aria-controls={id} onClick={turn}>
          {open ? less : more}
        </button>
      </div>
    </div>
  );
}
