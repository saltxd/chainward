import { lay, STRAND_ROOM, type Word } from './strand';
import type { Picture } from './Stage';
import type { Point } from './view';

const number = (e: Element, name: string) => Number(e.getAttribute(name));

/**
 * The thread of the page, laid out anew for a whole screen. On the page it is a column, three times as
 * high as it is wide, and all of it on a screen was a strip nobody could read. The names come from the
 * page, so nothing is sent a second time.
 */
export function roomy(onPage: SVGSVGElement): Picture & { moved: (at: Point) => Point } {
  const svg = onPage.cloneNode(true) as SVGSVGElement;
  const texts = [...svg.querySelectorAll('text')];
  const before = texts.map((t): Point => [number(t, 'x') + number(t, 'textLength') / 2, number(t, 'y') - number(t, 'font-size') * 0.235]);
  const d = lay(
    texts.map((t, bead) => ({ text: t.textContent ?? '', size: number(t, 'font-size'), width: number(t, 'textLength'), bead })),
    STRAND_ROOM,
  );
  d.placed.forEach((w: Word, i) => {
    texts[i]!.setAttribute('x', String(w.x));
    texts[i]!.setAttribute('y', String(w.y));
  });
  const thread = svg.querySelector('defs path')!;
  thread.setAttribute('d', d.thread);
  // The page keeps its own thread under the old name.
  thread.id = 'strand-room';
  svg.querySelectorAll('use').forEach((u) => u.setAttribute('href', '#strand-room'));
  svg.querySelectorAll('circle').forEach((c) => {
    c.setAttribute('cx', String(d.start[0]));
    c.setAttribute('cy', String(d.start[1]));
  });
  /** A place on the page, in the new layout: the name nearest to it. */
  const moved = ([x, y]: Point): Point => {
    const far = before.map((at, i) => Math.hypot(Math.max(Math.abs(at[0] - x) - d.placed[i]!.width / 2, 0), at[1] - y));
    return d.placed[far.indexOf(Math.min(...far))]!.middle;
  };
  return { className: svg.getAttribute('class')!, frame: [d.width, d.height], inside: svg.innerHTML, start: d.start, moved };
}
