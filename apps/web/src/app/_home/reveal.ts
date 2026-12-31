/**
 * Lets what is still below the screen come up as the reader gets to it. What can be read already stays as
 * it is: the page arrives complete, and only then starts to move. Styles are under [data-reveal] in home.css.
 */

const PIECES = '.sec, h2.rise, .rv, .paysheet, .marks, .loop';

export function revealOnScroll(page: HTMLElement): () => void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  const seen = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        target.classList.add('in');
        seen.unobserve(target);
      }
    },
    { rootMargin: '0px 0px -12% 0px', threshold: 0.08 },
  );
  for (const el of page.querySelectorAll(PIECES)) {
    if (el.getBoundingClientRect().top < window.innerHeight) el.classList.add('in', 'was');
    else seen.observe(el);
  }
  page.dataset.reveal = '';
  return () => {
    seen.disconnect();
    delete page.dataset.reveal;
  };
}
