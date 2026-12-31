#!/usr/bin/env python3
"""Make the PDF of the sample result, from the sheet on /screen itself.

It is for the visitor who has to show the result to someone else, so it is on paper instead of black, and says who
made it, what it costs and where to send a list. Two A4 pages: the answer with its drawing and the three calls, then the
two largest groups, what the check can't tell, and what the full one adds. The payments themselves stay on the site.
Every link is absolute.

Output: apps/web/public/story/chainward-sample-bankr.pdf (another program needs another name: the old file stays in
        caches for a day)
Usage:  uv run --with playwright --with pymupdf python build-sample-pdf.py [base url of a running site]
Run it again after any change to app/screen/winners-sheet.tsx, components/evidence/WinnersMap.tsx or src/cases.
"""

import sys
from pathlib import Path

import pymupdf
from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parents[2] / "public/story/chainward-sample-bankr.pdf"
SITE = "https://chainward.ai"
# Laid out at this width, then scaled onto A4 (794 x 1123).
PAGE = (1000, 1414)

CSS = """
html, body { margin: 0; background: #ddd3c0 !important; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.press { background: #ddd3c0 !important; color: #1b1815; min-height: 0 !important; }
.press .sheet.paper { box-sizing: border-box; width: 1000px; height: 1412px; margin: 0; padding: 50px 64px 34px; overflow: hidden;
  display: flex; flex-direction: column; background: #ddd3c0; }
.press .sheet.paper + .sheet.paper { break-before: page; font-size: 16.5px; padding-top: 36px; padding-bottom: 30px; }
/* Each text size is its own cut of the font, and a PDF stores every letter of every cut. One cut will do for small text. */
.press .sheet :not(.press-display, .press-display *, h3 b, h4 b) { font-optical-sizing: none; }
.press .sheet > * { flex: none; }
.press .sheet .sheet-verdict { font-size: 58px; margin-top: 34px; }
.press .sheet .sheet-map { margin-top: 32px; }
.press .sheet .sheet-calls { margin-top: 40px; padding-top: 30px; grid-template-columns: 5fr 5fr 4fr; gap: 40px; }
.press .sheet .sheet-call h3 b { font-size: 124px; }
.press .sheet > :is(.sheet-groups, .sheet-close, .sheet-more):first-child { margin-top: 0; }
.press .sheet .sheet-two { grid-template-columns: 1fr 1fr; }
.press .sheet :is(.sheet-groups > p, .sheet-more > p, footer) { max-width: none; }
.press .sheet .sheet-groups > :is(.sheet-both, .sheet-small) { margin-top: 13px; }
.press .sheet .sheet-groups > .sheet-small + .sheet-small { margin-top: 10px; }
.press .sheet .sheet-close { gap: 16px 40px; margin-top: 19px; }
.press .sheet .sheet-close ul { column-gap: 40px; }
.press .sheet .sheet-more { margin-top: 17px; }
.press .sheet :is(.chip-copy, .lx-go, summary) { display: none !important; }
.press .sheet .chip-go { padding-right: 9px; }
.press .sheet a.sheet-link { color: #1b1815; }
.press .sheet .sheet-foot { margin-top: auto; padding-top: 14px; border-top: 1px solid #1b1815; color: #5b5142; font-size: 17px; }
.press .sheet .sheet-foot b { font-weight: 600; color: #1b1815; }
.press .sheet .sheet-foot a { color: #1b1815; }
"""

# One for each page: a page that is passed on alone still says who made it.
FEET = [
    """
<b>A sample result from ChainWard</b>, made from public data. Bankr didn\u2019t order it. A link between wallets is a reason
to look, not proof that one person holds them.
""",
    """
<b>Paying a list of wallets?</b> Send it to ChainWard first: <a href="SITE/screen">chainward.ai/screen</a> or
<a href="mailto:hello@chainward.ai">hello@chainward.ai</a>. The first check is free. The full one is TERMS. We don\u2019t
publish or sell your list, your project\u2019s name or what we find.
""",
]
TITLE = "ChainWard sample result: Bankr Rewards, Season 2"


def main(base: str) -> None:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page(viewport={"width": PAGE[0], "height": PAGE[1]}, reduced_motion="reduce")
        # Without the site's own scripts: they would still be starting up while this one rebuilds the page.
        page.route("**/_next/static/chunks/**", lambda route: route.abort())
        page.goto(f"{base}/screen", wait_until="load")
        page.emulate_media(media="screen")
        page.evaluate(
            """([site, feet]) => {
              const first = document.querySelector('.sheet');
              first.classList.add('paper');
              for (const a of first.querySelectorAll('a[href^="/"]')) a.href = site + a.getAttribute('href');
              // What the price is, the page says. The rows of the file are a tease that paper can do without.
              const terms = document.querySelector('.offers').textContent.match(/It is (\\$[^.]+)\\./)[1];
              first.querySelector('.sheet-bar b').prepend('Sample by ChainWard: ');
              for (const gone of first.querySelectorAll('.sheet-jump, .sheet-rows, .sheet-more .sheet-small')) gone.remove();
              // The payments are a table of their own. On paper their count points to it.
              for (const all of first.querySelectorAll('details')) {
                const p = document.createElement('p');
                p.className = 'sheet-small';
                p.append(all.querySelector('summary').textContent + ': ');
                const at = all.querySelector('table').id;
                const a = document.createElement('a');
                a.className = 'sheet-link';
                a.href = `${site}/screen#${at}`;
                a.textContent = 'chainward.ai/screen';
                p.append(a);
                all.replaceWith(p);
              }
              const second = document.createElement('article');
              second.className = 'sheet paper';
              const parts = [...first.children];
              second.append(...parts.slice(parts.indexOf(first.querySelector(':scope > .sheet-groups'))));
              [first, second].forEach((sheet, i) => {
                const f = document.createElement('p');
                f.className = 'sheet-foot';
                f.innerHTML = feet[i].replace('SITE', site).replace('TERMS', terms);
                sheet.append(f);
              });
              document.querySelector('.press').replaceChildren(first, second);
            }""",
            [SITE, FEET],
        )
        page.add_style_tag(content=CSS)
        page.evaluate("document.fonts.ready")
        heights = page.evaluate("[...document.querySelectorAll('.sheet.paper')].map((p) => p.scrollHeight)")
        for n, height in enumerate(heights, 1):
            if height > PAGE[1]:
                raise SystemExit(f"Page {n} is {height} px high and no longer fits ({PAGE[1]}).")
        raw = page.pdf(format="A4", scale=794 / PAGE[0], print_background=True)
        browser.close()
    # Chrome writes every small object on its own; packed together they take less room.
    with pymupdf.open(stream=raw) as pdf:
        if len(pdf) != len(heights):
            raise SystemExit(f"{len(pdf)} pages came out of {len(heights)} sheets.")
        pdf.set_metadata({**pdf.metadata, "title": TITLE})
        pdf.save(OUT, garbage=4, deflate=True, use_objstms=1)
    print(f"{OUT.name}: {OUT.stat().st_size:,} bytes, {len(heights)} pages")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000")
