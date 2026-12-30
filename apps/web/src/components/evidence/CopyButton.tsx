'use client';

import { useEffect, useState } from 'react';

/** Copies a whole address or transaction. The page shows it shortened, and look-alikes share the short form. */
export function CopyButton({ value, what }: { value: string; what: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const later = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(later);
  }, [copied]);

  return (
    <button
      type="button"
      className={`chip-copy${copied ? ' is-copied' : ''}`}
      aria-label={copied ? 'Copied' : `Copy ${what}`}
      title={copied ? 'Copied' : `Copy ${what}`}
      onClick={() => {
        navigator.clipboard?.writeText(value).then(() => setCopied(true), () => undefined);
      }}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        {copied ? <path d="M3 8.5l3.2 3.2L13 4.8" /> : <path d="M5.5 5.5v-3h8v8h-3M2.5 5.5h8v8h-8z" />}
      </svg>
    </button>
  );
}
