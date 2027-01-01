import { useId } from 'react';
import type { StrandCase } from '@/cases/types';
import { count, wholeDollars } from '@/lib/money';
import { WalletChip } from './WalletChip';
import './evidence.css';

type Part = StrandCase['seen']['parts'][number];

const SIZE = 300;

/** Dollars as an area: the outsiders' dot is drawn to the same scale as the disc. */
function Disc({ pot, others }: Part) {
  const r = SIZE / 2;
  const small = r * Math.sqrt(others / pot);
  const at = SIZE - 14;
  return (
    <>
      <circle className="sn-pot" cx={r} cy={r} r={r} />
      <circle className="sn-ring" cx={at} cy={at} r={Math.max(small + 6, 9)} />
      <circle className="sn-others" cx={at} cy={at} r={small} />
    </>
  );
}

/** One dot each, row by row. A pattern draws them, so 5,000 dots weigh as much as one. */
function Dots({ pot, others }: Part) {
  const id = useId();
  const all = pot + others;
  const side = Math.ceil(Math.sqrt(all));
  const cell = SIZE / side;
  const dots = (from: number, to: number) => {
    // Whole rows, and the parts of a row before and after them.
    const [a, b] = [Math.ceil(from / side), Math.floor(to / side)];
    const box = (x: number, y: number, w: number, h: number) => (w > 0 && h > 0 ? `M${x * cell} ${y * cell}h${w * cell}v${h * cell}h${-w * cell}z` : '');
    if (a > b) return box(from % side, b, to - from, 1);
    return box(from % side, a - 1, a * side - from, 1) + box(0, a, side, b - a) + box(0, b, to % side, 1);
  };
  return (
    <>
      {(['pot', 'others'] as const).map((who) => (
        <pattern key={who} id={`${id}${who}`} width={cell} height={cell} patternUnits="userSpaceOnUse">
          <circle className={`sn-${who}`} cx={cell / 2} cy={cell / 2} r={cell * 0.36} />
        </pattern>
      ))}
      <path d={dots(0, pot)} fill={`url(#${id}pot)`} />
      <path d={dots(pot, all)} fill={`url(#${id}others)`} />
    </>
  );
}

/** What a token's page showed, and how much of it came from the pot. */
export function Seen({ seen }: { seen: StrandCase['seen'] }) {
  return (
    <figure className="ev sn" id="seen">
      <figcaption className="ev-head">
        <h2 className="ev-verdict press-display">{seen.verdict}</h2>
        <p className="ev-sub">{seen.sub}</p>
      </figcaption>
      <div className="sn-parts">
        {seen.parts.map((part) => (
          <section key={part.name}>
            <h3>
              {part.name} <span>{part.money ? wholeDollars(part.pot + part.others) : count(part.pot + part.others)}</span>
            </h3>
            <svg viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={part.text}>
              {part.money ? <Disc {...part} /> : <Dots {...part} />}
            </svg>
            <p>{part.text}</p>
          </section>
        ))}
      </div>
      <ul className="lw-key">
        <li>
          <i className="key-dot key-dot--pot" /> The group itself, or a wallet it gave something to
        </li>
        <li>
          <i className="key-dot" /> Outsiders
        </li>
        <li>
          <i className="key-none" /> One dot is one address, the disc is dollars
        </li>
      </ul>
      <div className="ev-foot td-foot">
        <p className="td-note">{seen.note}</p>
        <p className="td-chips">
          <WalletChip value={seen.token.address} chain={seen.token.chain} label={seen.token.label} />
        </p>
      </div>
    </figure>
  );
}
