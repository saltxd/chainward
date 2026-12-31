import type { CSSProperties } from 'react';

/** One loop of the TermiX decode, as its table lists it (Base, Sep 14, UTC). */
const LOOP = [
  { time: '06:12', from: 'A', to: 'B', paid: '$28.68' },
  { time: '06:41', from: 'B', to: 'C', paid: '$27.82' },
  { time: '07:19', from: 'C', to: 'A', paid: '$27.49' },
];

const RING = { cx: 165, cy: 140, r: 80.45 };

/** A point on the ring, in degrees from its top. */
function onRing(degrees: number): { x: number; y: number } {
  const angle = ((degrees - 90) * Math.PI) / 180;
  const place = (middle: number, along: number) => Number((middle + RING.r * along).toFixed(1));
  return { x: place(RING.cx, Math.cos(angle)), y: place(RING.cy, Math.sin(angle)) };
}

const WALLETS = [
  { name: 'A', at: onRing(0), label: { x: 165, y: 40, textAnchor: 'middle' } },
  { name: 'B', at: onRing(120), label: { x: 252, y: 197, textAnchor: 'start' } },
  { name: 'C', at: onRing(240), label: { x: 78, y: 197, textAnchor: 'end' } },
] as const;

/** Three wallets pay each other in a circle: the picture, and the same three payments as a list. */
export function Loop() {
  return (
    <div className="loop">
      <svg
        className="loop-ring rv"
        style={{ '--d': 2 } as CSSProperties}
        viewBox="0 0 330 276"
        role="img"
        aria-label="Three wallets on a circle. A pays B, B pays C, C pays A."
      >
        <circle className="loop-track" {...RING} />
        <circle className="loop-money" {...RING} transform={`rotate(-90 ${RING.cx} ${RING.cy})`} />
        {[60, 180, 300].map((degrees) => {
          const { x, y } = onRing(degrees);
          return (
            <path
              key={degrees}
              className="loop-arrow"
              d="M-5-4.5 6 0-5 4.5Z"
              transform={`translate(${x} ${y}) rotate(${degrees})`}
            />
          );
        })}
        {WALLETS.map(({ name, at, label }) => (
          <g key={name}>
            <circle className="loop-wallet" cx={at.x} cy={at.y} r="7.5" />
            <text className="loop-name" {...label}>
              {name}
            </text>
          </g>
        ))}
        <text x="252" y="88">
          <tspan className="loop-time">{LOOP[0]!.time}</tspan>
          <tspan x="252" dy="19">
            {LOOP[0]!.paid}
          </tspan>
        </text>
        <text x="165" y="250" textAnchor="middle">
          <tspan className="loop-time">{LOOP[1]!.time}</tspan>
          <tspan dx="12">{LOOP[1]!.paid}</tspan>
        </text>
        <text x="78" y="88" textAnchor="end">
          <tspan className="loop-time">{LOOP[2]!.time}</tspan>
          <tspan x="78" dy="19">
            {LOOP[2]!.paid}
          </tspan>
        </text>
      </svg>
      <div className="rv" style={{ '--d': 3 } as CSSProperties}>
        <ol className="hops">
          {LOOP.map((hop, i) => (
            <li key={hop.time} style={{ '--n': i } as CSSProperties}>
              <time>{hop.time}</time>
              <span>
                {hop.from} pays {i === LOOP.length - 1 ? <em>{hop.to}</em> : hop.to}
              </span>
              <b>{hop.paid}</b>
            </li>
          ))}
        </ol>
        <p className="note">September 14, UTC, on Base. One of the loops in the TermiX investigation.</p>
      </div>
    </div>
  );
}
