import type { ReactNode } from 'react';

/** Three groups the TermiX decode published, each with a small drawing of what ties it together. */
const GROUPS: { wallets: string; tie: string; detail: string; drawing: ReactNode }[] = [
  {
    wallets: '5',
    tie: 'Same funder',
    detail: 'One wallet paid four new ones. Each hired within 86 seconds of signing up.',
    drawing: (
      <>
        <path className="tie-link" d="M4 8L21 2M4 8l17-2M4 8l17 2M4 8l17 6" />
        <circle className="tie-hub" cx="4" cy="8" r="2.6" />
        <path className="tie-wallet" d="M22 2h0M22 6h0M22 10h0M22 14h0" />
      </>
    ),
  },
  {
    wallets: '400',
    tie: 'Same burst',
    detail: 'Funded from one account on the morning of Aug 11, $49.83 to $74.75 each.',
    drawing: (
      <>
        <path className="tie-ground" d="M1 13.5h24M3 13v-2M22 13v-1.5" />
        <path className="tie-link" d="M8 13V4M9.8 13V3M11.6 13V5M13.4 13V2M15.2 13V4M17 13V5.5" />
      </>
    ),
  },
  {
    wallets: '79',
    tie: 'Same exit',
    detail: 'Sent $2,988.90 to one address inside 98 seconds on Sep 22.',
    drawing: (
      <>
        <path className="tie-link" d="M4 2l17 6M4 6l17 2M4 10l17-2M4 14l17-6" />
        <circle className="tie-hub" cx="22" cy="8" r="2.6" />
        <path className="tie-wallet" d="M4 2h0M4 6h0M4 10h0M4 14h0" />
      </>
    ),
  },
];

export function Ties() {
  return (
    <div className="ties">
      <h3>Three of the groups, with what ties them</h3>
      <ul>
        {GROUPS.map((g) => (
          <li key={g.wallets}>
            <b>{g.wallets}</b>
            <div>
              <strong>
                <svg width="26" height="16" viewBox="0 0 26 16" fill="none" aria-hidden="true">
                  {g.drawing}
                </svg>
                {g.tie}
              </strong>
              <span>{g.detail}</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
