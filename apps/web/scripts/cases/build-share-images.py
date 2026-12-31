#!/usr/bin/env python3
"""Make the pictures of a finding's linked-wallets drawing, from the drawing on its own page.

X fetches static files reliably and dynamic ones often not, so the card is a file. The tall one is
for a chat, a phone or a slide.

Output: apps/web/public/decodes/<slug>/linked-wallets.png       1200 x 675, the page's share card
        apps/web/public/decodes/<slug>/linked-wallets-tall.png  1080 x 1350
Usage:  uv run --with playwright python build-share-images.py <slug> [base url of a running site]
Run it again after any change to src/cases or src/components/evidence.
"""

import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

PUBLIC = Path(__file__).resolve().parents[2] / "public/decodes"
CARDS = {
    "linked-wallets.png": ("wide", 1200, 675, 1),
    "linked-wallets-tall.png": ("tall", 1080, 1350, 1),
}

# The card is put together from the figure's own parts, so it can't say anything the page doesn't.
BUILD = """([shape]) => {
  const fig = document.querySelector('#linked-wallets');
  const take = (s) => fig.querySelector(s).cloneNode(true);
  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); e.className = cls; e.append(...kids); return e; };
  const steps = [...fig.querySelectorAll('.lw-steps li')];
  const step = (i) => el('p', 'c-step c-step--' + i, el('span', '', steps[i].querySelector('.lw-when').textContent), el('b', '', steps[i].querySelector('b').textContent));
  const fact = (name, value, cls = '') => el('p', 'c-fact ' + cls, el('span', '', name), el('b', '', value));
  const money = fig.querySelector('.lw-fact--money dd').childNodes[0].textContent;
  const card = el('div', 'ev card card--' + shape + ' card--' + fig.dataset.kind,
    el('div', 'c-head', el('p', 'c-program', fig.dataset.program), take('.ev-verdict'), take('.ev-sub')),
    el('div', 'c-plot', take('.lw-svg--' + shape), step(0), step(2)),
    el('div', 'c-facts', fact(fig.querySelector('.lw-fact--money dt').textContent, money, 'is-money'), fact('Confidence', fig.querySelector('.conf-level').textContent)),
    el('div', 'c-foot', document.querySelector('.ph-name').cloneNode(true), take('.checked')));
  document.querySelector('.press').replaceChildren(card);
}"""

CSS = """
html, body { margin: 0; overflow: hidden; }
nextjs-portal { display: none; }
.press { min-height: 0 !important; }
.press .card { container: none; position: relative; box-sizing: border-box; overflow: hidden; background: var(--paper); }
.press .card p { margin: 0; }
.press .card .lw-svg { display: block; width: 100%; max-width: none; margin: 0; }
.press .card .c-step { position: absolute; display: grid; gap: 1px; line-height: 1.2; }
.press .card .c-step span, .press .card .c-fact span { color: var(--ink-faint); }
.press .card .c-step b { font-weight: 600; color: var(--ink); text-wrap: balance; }
.press .card .c-fact { display: grid; line-height: 1.15; }
.press .card .c-fact b { font-family: var(--font-display); font-weight: 400; color: var(--ink); }
.press .card .c-fact.is-money b { color: var(--oxblood); }
.press .card .c-facts, .press .card .c-foot { display: flex; align-items: baseline; }
.press .card .lw-no { display: none; }
.press .card .c-program { color: var(--ink-soft); }
.press .card .checked { margin: 0; }
.press .card .checked li { align-items: center; }
.press .card .checked a { text-decoration: none; }

.press .card--wide { width: 1200px; height: 675px; padding: 40px 52px 34px; }
.press .card--wide .c-program { margin-bottom: 12px; font-size: 23px; }
.press .card--wide .ev-verdict { max-width: 8.9em; font-size: 44px; line-height: 1.05; }
.press .ev.card--wide p.ev-sub { margin-top: 14px; font-size: 25px; white-space: nowrap; }
.press .card--wide .c-head { position: relative; z-index: 1; width: 500px; }
.press .card--wide .c-plot { position: absolute; top: 72px; right: 44px; width: 748px; }
.press .card--wide .c-step { font-size: 21px; }
.press .card--wide .c-step--0 { display: none; }
.press .card--wide .c-step--2 { right: 0; top: 292px; width: 178px; text-align: right; }
.press .card--wide .c-facts { position: absolute; left: 52px; bottom: 96px; gap: 40px; }
.press .card--wide .c-fact { font-size: 20px; }
.press .card--wide .c-fact b { font-size: 46px; }
.press .card--wide .c-foot { position: absolute; right: 52px; bottom: 34px; left: 52px; justify-content: space-between; }
.press .card--wide .c-foot .ph-name { font-size: 29px; }
.press .card--wide .checked { font-size: 19px; }

/* The crowd is as wide as the headline, so the drawing stands beside it. */
.press .card--wide.card--agents .ev-verdict { max-width: 8.6em; font-size: 43px; }
.press .card--wide.card--agents .c-head { width: 400px; }
.press .card--wide.card--agents .c-plot { top: 60px; right: 40px; width: 716px; }
.press .card--wide.card--agents .c-step--0 { display: grid; top: 66px; left: 0; width: 294px; text-align: center; }
.press .card--wide.card--agents .c-step--2 { top: 398px; right: -8px; width: 150px; }

/* The wheel says itself what everybody else traded. */
.press .card--trades .c-step--2 { display: none; }
.press .card--wide.card--trades .c-program { font-size: 22px; white-space: nowrap; }

.press .card--tall { width: 1080px; height: 1350px; padding: 52px 68px 48px; }
.press .card--tall .c-program { margin-bottom: 18px; font-size: 34px; }
.press .card--tall .ev-verdict { max-width: 15em; font-size: 66px; line-height: 1.05; }
.press .ev.card--tall p.ev-sub { margin-top: 14px; font-size: 37px; }
.press .card--tall .c-plot { position: absolute; top: 424px; left: 332px; width: 460px; }
.press .card--tall .c-step { width: 270px; font-size: 28px; }
.press .card--tall .c-step--0 { top: 34px; left: -264px; }
.press .card--tall .c-step--2 { right: -262px; bottom: 10px; }
.press .card--tall .c-facts { position: absolute; left: 68px; bottom: 122px; flex-direction: column; gap: 22px; }
.press .card--tall .c-fact { font-size: 27px; }
.press .card--tall .c-fact b { font-size: 64px; }
.press .card--tall .c-foot { position: absolute; right: 68px; bottom: 44px; left: 68px; justify-content: space-between; }
.press .card--tall .c-foot .ph-name { font-size: 38px; }
.press .card--tall .checked { font-size: 25px; }
.press .card--tall.card--trades .c-plot { top: 410px; left: 380px; width: 620px; }
.press .card--tall.card--trades .c-step--0 { top: 48px; left: -312px; }
"""


def main(slug: str, base: str) -> None:
    folder = PUBLIC / slug
    folder.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        for name, (shape, width, height, scale) in CARDS.items():
            page = browser.new_page(viewport={"width": width, "height": height}, device_scale_factor=scale)
            # Without its scripts: on a busy machine they start late and put the article back over the card.
            page.route("**/_next/static/chunks/**", lambda route: route.abort())
            page.goto(f"{base}/decodes/{slug}", wait_until="load")
            page.evaluate(BUILD, [shape])
            page.add_style_tag(content=CSS)
            page.evaluate("document.fonts.ready")
            page.wait_for_timeout(300)
            page.screenshot(path=folder / name)
            page.close()
            print(f"{name}: {(folder / name).stat().st_size:,} bytes, {width * scale} x {height * scale}")
        browser.close()


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "http://localhost:3000")
