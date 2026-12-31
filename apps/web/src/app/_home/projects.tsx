import type { CSSProperties } from 'react';
import { CLEAN, LINKED } from './december';

/** The room of one project, the line they stand on, and the ring round one with linked wallets. */
const STEP = 46;
const LINE = 24;
const RING = 15.5;

const middle = (place: number) => (place + 0.5) * STEP;
/** From the top, all the way round. */
const ring = (x: number) => `M${x} ${LINE - RING}a${RING} ${RING} 0 1 1 0 ${2 * RING}a${RING} ${RING} 0 1 1 0 ${-2 * RING}`;

type Mark = 'linked' | 'clean' | 'yours';

/**
 * Projects side by side, a dot each. A ring means that linked wallets were on the list. Nothing runs from one project
 * to the next: everywhere on this page a red line is a payment, and there is none between them.
 */
function Row({ marks, className, places = marks.length, first = 0 }: { marks: Mark[]; className: string; places?: number; first?: number }) {
  const dots = marks.flatMap((mark, i) => (mark === 'yours' ? [] : [`M${middle(i)} ${LINE}h.01`]));
  return (
    <svg className={`projects ${className}`} viewBox={`0 0 ${places * STEP} ${2 * LINE}`} fill="none" aria-hidden="true">
      {marks.map((mark, i) =>
        mark === 'linked' ? (
          <path key={i} className="projects-ring" d={ring(middle(i))} pathLength={1} style={{ '--i': first + i } as CSSProperties} />
        ) : null,
      )}
      <path className="projects-dots" d={dots.join('')} />
      {marks.includes('yours') && <circle className="projects-yours" cx={middle(marks.indexOf('yours'))} cy={LINE} r={RING - 1} />}
    </svg>
  );
}

const linked = Array<Mark>(LINKED).fill('linked');
const clean = Array<Mark>(CLEAN).fill('clean');

/** All of them in one row, where the page has the room. */
export const AllProjects = () => <Row className="projects--all" marks={[...linked, ...clean, 'yours']} />;

/** The same in parts for a phone, eight places to a row, each part above its number. */
const part = { className: 'projects--part', places: 8 };
export const LinkedProjects = () => (
  <>
    <Row {...part} marks={linked.slice(0, 8)} />
    <Row {...part} marks={linked.slice(8)} first={8} />
  </>
);
export const CleanProjects = () => <Row {...part} marks={clean} />;
export const YourProject = () => <Row {...part} marks={['yours']} />;
