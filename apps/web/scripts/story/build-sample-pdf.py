#!/usr/bin/env python3
"""Make the PDF of the sample result page, from the sheet on /screen itself.

It is for the visitor who has to show the result to someone else, so it says who made it and
where to send a list. Three A4 pages: the group and its drawing, where the money went with the
whole list, and what the rest of a check holds. Every link is absolute.

Output: apps/web/public/story/chainward-sample-result.pdf
Usage:  uv run --with playwright --with pymupdf python build-sample-pdf.py [base url of a running site]
Run it again after any change to app/screen/sample-page.tsx, sample.ts or src/cases.
"""

import sys
from pathlib import Path

import pymupdf
from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parents[2] / "public/story/chainward-sample-result.pdf"
SITE = "https://chainward.ai"
# Laid out at the width of the sheet on the site, then scaled onto A4 (794 x 1123).
PAGE = (1000, 1414)

CSS = """
html, body { margin: 0; background: #ddd3c0 !important; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.press { background: #ddd3c0 !important; color: #1b1815; min-height: 0 !important; }
.press .paper { box-sizing: border-box; width: 1000px; height: 1412px; margin: 0; padding: 50px 64px 34px !important; overflow: hidden;
  display: flex; flex-direction: column; background: #ddd3c0 !important; box-shadow: none; font-size: 18px !important; line-height: 1.42; }
.press .paper + .paper { break-before: page; }
/* Each text size is its own cut of the font, and a PDF stores every letter of every cut. One cut will do for small text. */
.press .paper :not(.press-display, .press-display *) { font-optical-sizing: none; }
.press .paper > * { flex: none; }
.press .paper h3 { margin-top: 32px; }
.press .paper .paper-answer { margin-top: 20px; font-size: 46px; }
.press .paper .paper-note { margin-top: 12px; }
.press .paper > .checked { margin-top: 12px; }
.press .paper .paper-figure { margin-top: 22px; }
.press .paper > .paper-figure:first-child { margin-top: 0; padding-top: 0; border-top: 0; }
.press .paper .paper-figure > .paper-part { margin: 4px 0 8px; }
.press .paper .ev-verdict { font-size: 36px; }
.press .paper .ev p.ev-sub { margin-top: 6px; font-size: 21px; }
.press .paper .lw-steps { margin-top: 0; }
/* The panel beside the drawing, as on a wide screen: together they fill the first page. */
.press .paper .lw-body { grid-template-columns: minmax(0, 1fr) 316px; gap: 34px; margin-top: 24px; }
.press .paper .lw-panel { grid-template-columns: minmax(0, 1fr); gap: 24px; }
.press .paper .lw-plot { gap: 26px; }
.press .paper .lw-steps { gap: 20px; }
.press .paper .paper-top td { padding-top: 7px; padding-bottom: 7px; }
.press .paper .lw-facts > div { padding: 7px 0; }
.press .paper .conf-list { gap: 4px; }
.press .paper .conf-text { font-size: 14px; }
.press .paper .conf p.conf-caveat { margin-top: 10px; padding-top: 8px; font-size: 15px; }
.press .paper .ev-foot { margin-top: 12px; padding-top: 10px; }
.press .paper :is(.chip-copy, .lx-go) { display: none; }
.press .paper .chip-go { padding-right: 9px; }
.paper .sheet-foot { margin-top: auto; padding-top: 12px; border-top: 1px solid #1b1815; font-size: 16px; line-height: 1.45; color: #5b5142; }
.sheet-foot b { font-weight: 600; color: #1b1815; }
"""

FOOT = """
<b>A sample result from ChainWard.</b> It is made from our published investigation, so anyone can check it:
<a href="%s/decodes/termix-on-chain">chainward.ai/decodes/termix-on-chain</a>. A link between wallets is a reason to
look, not proof that one person holds them.<br>
<b>Paying a list of wallets?</b> Send it to ChainWard first: <a href="%s/screen">chainward.ai/screen</a> or
<a href="mailto:hello@chainward.ai">hello@chainward.ai</a>. The first check is free, and we don\u2019t publish or sell your list.
""" % (SITE, SITE)


def main(base: str) -> None:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page(viewport={"width": PAGE[0], "height": PAGE[1]})
        page.goto(f"{base}/screen", wait_until="load")
        page.emulate_media(media="screen")
        page.evaluate(
            """([site, foot]) => {
              const first = document.querySelector('.paper');
              for (const a of first.querySelectorAll('a[href^="/"]')) a.href = site + a.getAttribute('href');
              const cut = (from) => {
                const sheet = document.createElement('div');
                sheet.className = 'paper';
                const all = [...first.children];
                sheet.append(...all.slice(all.indexOf(from)));
                return sheet;
              };
              // From the back: the last page starts at "Also worth a look", the second at the money.
              const third = cut([...first.querySelectorAll(':scope > h3')].find((h) => h.textContent === 'Also worth a look'));
              const second = cut(first.querySelectorAll(':scope > .paper-figure')[1]);
              const f = document.createElement('p');
              f.className = 'sheet-foot';
              f.innerHTML = foot;
              third.append(f);
              document.querySelector('.press').replaceChildren(first, second, third);
              document.title = 'ChainWard sample result: TermiX points program';
            }""",
            [SITE, FOOT],
        )
        page.add_style_tag(content=CSS)
        page.evaluate("document.fonts.ready")
        heights = page.evaluate("[...document.querySelectorAll('.paper')].map((p) => p.scrollHeight)")
        for n, height in enumerate(heights, 1):
            if height > PAGE[1]:
                raise SystemExit(f"Page {n} is {height} px high and no longer fits ({PAGE[1]}).")
        raw = page.pdf(format="A4", scale=794 / PAGE[0], print_background=True)
        browser.close()
    # Chrome writes every small object on its own; packed together they take less room.
    with pymupdf.open(stream=raw) as pdf:
        if len(pdf) != len(heights):
            raise SystemExit(f"{len(pdf)} pages came out of {len(heights)} sheets.")
        pdf.save(OUT, garbage=4, deflate=True, use_objstms=1)
    print(f"{OUT.name}: {OUT.stat().st_size:,} bytes, {len(heights)} pages")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000")
