#!/usr/bin/env python3
"""Make the PDF of the sample result page, from the sheet on /screen itself.

It is for the visitor who has to show the result to someone else, so it says who made it and
where to send a list. One A4 page, and every link is absolute.

Output: apps/web/public/story/chainward-sample-result.pdf
Usage:  uv run --with playwright python build-sample-pdf.py [base url of a running site]
Run it again after any change to app/screen/sample-page.tsx or sample.ts.
"""

import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parents[2] / "public/story/chainward-sample-result.pdf"
SITE = "https://chainward.ai"
A4 = (794, 1123)

CSS = """
html, body { margin: 0; background: #ddd3c0 !important; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.press { background: #ddd3c0 !important; color: #1b1815; min-height: 0 !important; }
.paper { box-sizing: border-box; width: 794px; min-height: 1122px; margin: 0; padding: 44px 60px 30px !important;
  display: flex; flex-direction: column; background: #ddd3c0 !important; box-shadow: none; font-size: 15px !important; line-height: 1.4; }
.paper h3 { margin: 22px 0 7px !important; font-size: 17px; }
.press .paper .paper-answer { margin-top: 20px; font-size: 44px; }
.paper .paper-note { margin-top: 12px; }
.paper-split td { padding-top: 6px; padding-bottom: 6px; text-wrap: balance; }
.paper-groups p { text-wrap: pretty; }
.paper-groups li { padding: 9px 0 9px; }
.paper header { font-size: 14px; }
.paper-split th { font-size: 13.5px; }
.paper .paper-proof { margin-top: 2px; }
.paper .paper-proof { font-size: 13.5px; }
.paper .sheet-foot { margin-top: auto; padding-top: 11px; border-top: 1px solid #1b1815; font-size: 13px; line-height: 1.45; color: #5b5142; }
.sheet-foot b { font-weight: 600; color: #1b1815; }
@page { size: A4; margin: 0; }
"""

FOOT = """
<b>A sample result from ChainWard.</b> It is made from our published investigation, so anyone can check it:
<a href="%s/decodes/termix-on-chain">chainward.ai/decodes/termix-on-chain</a>. A link between wallets is a reason to
look, not proof that one person holds them.<br>
<b>Paying a list of wallets?</b> Send it to ChainWard first: <a href="%s/screen">chainward.ai/screen</a> or
<a href="mailto:hello@chainward.ai">hello@chainward.ai</a>. The first check is free, and we don\u2019t publish or share your list.
""" % (SITE, SITE)


def main(base: str) -> None:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page(viewport={"width": A4[0], "height": A4[1]})
        page.goto(f"{base}/screen", wait_until="load")
        page.emulate_media(media="screen")
        page.evaluate(
            """([site, foot]) => {
              const sheet = document.querySelector('.paper');
              for (const a of sheet.querySelectorAll('a[href^="/"]')) a.href = site + a.getAttribute('href');
              const f = document.createElement('p');
              f.className = 'sheet-foot';
              f.innerHTML = foot;
              sheet.append(f);
              document.querySelector('.press').replaceChildren(sheet);
              document.title = 'ChainWard sample result: TermiX points program';
            }""",
            [SITE, FOOT],
        )
        page.add_style_tag(content=CSS)
        page.evaluate("document.fonts.ready")
        height = page.evaluate("document.querySelector('.paper').getBoundingClientRect().height")
        if height > A4[1]:
            raise SystemExit(f"The sheet is {height:.0f} px high and no longer fits one page ({A4[1]}).")
        page.pdf(path=OUT, prefer_css_page_size=True, print_background=True)
        browser.close()
    print(f"{OUT.name}: {OUT.stat().st_size:,} bytes, sheet {height:.0f} of {A4[1]} px")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000")
