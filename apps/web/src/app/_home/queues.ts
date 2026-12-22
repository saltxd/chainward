/**
 * The projects we read in December 2026, one mark each: `o` when some of the
 * rewards went to linked wallets or to the same money going round, `|` when we
 * tested them and found nothing we would stand behind. The page's counts are
 * counted from this line. The order says nothing about which project is which.
 */
export const READ = 'o|oooooo|o|o|oooo|o|o||';
export const CIRCLED = [...READ].filter((m) => m === 'o').length;
export const STRAIGHT = READ.length - CIRCLED;

const PEOPLE = 9;
/** A queue is a little shorter than the circle it closes into. */
const QUEUE = 88;
const CIRCLE = 2 * Math.PI * 21;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** A point `along` (-0.5 to 0.5) a line of `length`, bent `t` of the way into a circle around (0, 0). */
function bend(along: number, t: number): [x: number, y: number] {
  const length = lerp(QUEUE, CIRCLE, t);
  const s = along * length;
  if (t < 0.001) return [s, 0];
  const k = (2 * Math.PI * t) / length;
  const half = Math.PI * t;
  // Lowered by its own mean height, so it bends in place instead of rolling away.
  return [Math.sin(k * s) / k, (Math.sin(half) / half - Math.cos(k * s)) / k];
}

const at = ([x, y]: [number, number]) => `${x.toFixed(1)} ${y.toFixed(1)}`;

/** The people in it: one dot each, drawn as lines of no length with round ends. */
export function peoplePath(t: number): string {
  let d = '';
  for (let i = 0; i < PEOPLE; i++) {
    const inLine = i / (PEOPLE - 1) - 0.5;
    const inCircle = (i + 0.5) / PEOPLE - 0.5;
    d += `M${at(bend(lerp(inLine, inCircle, t), t))}h0`;
  }
  return d;
}

/** The thread through them, end to end. */
export function threadThrough(t: number): string {
  const steps = 40;
  let d = '';
  for (let i = 0; i <= steps; i++) d += `${i ? 'L' : 'M'}${at(bend(i / steps - 0.5, t))}`;
  return d;
}
