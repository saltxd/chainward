'use client';

import { useState, type ReactNode } from 'react';
import { parseTxHash } from '@/lib/paymentConfirm';

interface ClaimByHashProps {
  summary: string;
  hint: ReactNode;
  /** Gets a validated, lowercased hash. Verifies only; never sends money. If it rejects, the reason is shown and the hash stays typed in. */
  onSubmit: (txHash: string) => void | Promise<void>;
  disabled?: boolean;
}

/**
 * "Already paid? Paste your transaction hash." Rescues a buyer whose page lost
 * track of a payment, or who paid from another wallet or app. Collapsed by
 * default so it never competes with the pay button.
 */
export function ClaimByHash({ summary, hint, onSubmit, disabled }: ClaimByHashProps) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hash = parseTxHash(value);
  const invalid = value.trim() !== '' && !hash;

  return (
    <details className="brf-claim">
      <summary className="press-link">{summary}</summary>
      <form
        className="brf-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!hash || disabled || busy) return;
          setBusy(true);
          setError(null);
          try {
            await onSubmit(hash);
            setValue('');
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="brf-hint">{hint}</p>
        <label>
          <span>Transaction hash</span>
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="0x…"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={invalid}
          />
        </label>
        {invalid && (
          <div className="brf-error">
            That isn&apos;t a transaction hash. It starts with 0x and has 64 more characters (0-9, a-f). A BaseScan link
            works too.
          </div>
        )}
        {error && <div className="brf-error">{error}</div>}
        <button className="press-btn press-btn--full" type="submit" disabled={!hash || disabled || busy} aria-busy={busy}>
          Check this payment
        </button>
      </form>
    </details>
  );
}
