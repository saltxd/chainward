import type { StrandCase } from '@/cases/types';
import { STRAND_PIECE, STRAND_TALL, STRAND_WIDE, string } from './strand';
import type { Shape } from './threads';

/** Every token in the order they came, on the one thread of money that went through them. The thread is long, so it is sent once and drawn twice. */
export function TokenStrand({ beads: all, shape, label, piece }: { beads: StrandCase['strand']['beads']; shape: Shape; label: string; piece?: StrandCase['strand']['piece'] }) {
  const tall = shape === 'tall';
  const beads = piece ? all.slice(...piece) : all;
  const d = string(beads, piece ? STRAND_PIECE : tall ? STRAND_TALL : STRAND_WIDE);
  const [x, y] = d.start;
  const id = `strand-${shape}`;
  return (
    <svg className={`lw-svg lw-svg--${shape} st-svg`} viewBox={`0 0 ${d.width} ${d.height}`} role="img" aria-label={label}>
      <defs>
        <path id={id} d={d.thread} />
      </defs>
      <use className="lw-glow" href={`#${id}`} />
      <use className="lw-passed" href={`#${id}`} />
      <circle className="lw-end-halo" cx={x} cy={y} r={tall ? 7 : 11} />
      <circle className="lw-end" cx={x} cy={y} r={tall ? 3.5 : 5.5} />
      {d.months.map((m) => (
        <text key={m.text} className="st-month" x={m.x} y={m.y} fontSize={m.size} textLength={Math.round(m.width)}>
          {m.text}
        </text>
      ))}
      {d.words.map((w) => (
        <text key={w.bead} className={beads[w.bead!]!.famous ? 'st-name' : 'st-name st-name--plain'} x={w.x} y={w.y} fontSize={w.size} textLength={Math.round(w.width)}>
          {w.text}
        </text>
      ))}
    </svg>
  );
}
