import type { CSSProperties, ReactNode } from 'react';

type Place = [x: number, y: number];

const round = (v: number) => Math.round(v * 10) / 10;
/** Every dot is one zero-length stroke with round ends. */
const dots = (places: Place[]) => places.map(([x, y]) => `M${round(x)} ${round(y)}h.01`).join('');
/** So many wallets in columns, from the top left. */
const block = (count: number, rows: number, [x, y]: Place, gap: number): Place[] =>
  Array.from({ length: count }, (_, i) => [x + Math.floor(i / rows) * gap, y + (i % rows) * gap]);
const between = ([x0, y0]: Place, [x1, y1]: Place, bend = 0.5) => {
  const mid = x0 + (x1 - x0) * bend;
  return `M${round(x0)} ${round(y0)}C${round(mid)} ${round(y0)} ${round(mid)} ${round(y1)} ${round(x1)} ${round(y1)}`;
};

/** The one wallet all the others have to do with. */
const Hub = ({ at: [x, y] }: { at: Place }) => (
  <>
    <circle className="tie-ring" cx={x} cy={y} r="9.5" />
    <circle className="tie-hub" cx={x} cy={y} r="5" />
  </>
);

const FOUR = block(4, 4, [222, 15], 30);
const BURST = block(400, 20, [122, 6.8], 5.6);
const EXIT = block(79, 8, [12, 14.5], 13);

/** Three links the TermiX decode published, each drawn with as many dots as it has wallets. */
const GROUPS: { wallets: string; tie: string; detail: string; drawing: ReactNode }[] = [
  {
    wallets: '5',
    tie: 'Same funder',
    detail: 'One wallet paid four new ones. Each bought its first job within 86 seconds of signing up.',
    drawing: (
      <>
        <path className="tie-link" d={FOUR.map((at) => between([14, 60], at)).join('')} />
        <path className="tie-wallet tie-wallet--large" d={dots(FOUR)} />
        <Hub at={[14, 60]} />
      </>
    ),
  },
  {
    wallets: '400',
    tie: 'Same burst',
    detail: 'Funded from one custodial account, which others use too, on the morning of August 11 (UTC). $49.83 to $74.75 each.',
    drawing: (
      <>
        <path className="tie-link tie-link--fine" d={BURST.slice(0, 20).map((at) => between([14, 60], at)).join('')} />
        <path className="tie-wallet tie-wallet--small" d={dots(BURST)} />
        <Hub at={[14, 60]} />
      </>
    ),
  },
  {
    wallets: '79',
    tie: 'Same exit',
    detail: 'Sent $2,988.90 to one address inside 98 seconds on September 22 (UTC).',
    drawing: (
      <>
        <path className="tie-link tie-link--fine" d={EXIT.map((at) => between(at, [222, 60], 0.7)).join('')} />
        <path className="tie-wallet" d={dots(EXIT)} />
        <Hub at={[222, 60]} />
      </>
    ),
  },
];

export function Ties() {
  return (
    <div className="ties">
      <h3 className="rv">Three of the links, up close</h3>
      <ul>
        {GROUPS.map((g, i) => (
          <li key={g.wallets} className="rv" style={{ '--d': i } as CSSProperties}>
            <svg viewBox="0 0 236 120" fill="none" aria-hidden="true">
              {g.drawing}
            </svg>
            <p>
              <b>
                {g.wallets} <span>{g.tie}</span>
              </b>
              {g.detail}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
