"""Cut Newsreader down for apps/web/public/fonts/newsreader-<n>/ (see apps/web/src/styles/fonts.css).

Input: the variable woff2 files Google Fonts serves for
  https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,200..800;1,6..72,200..800
saved in one folder as latin.woff2, latin-ext.woff2, italic-latin.woff2 and italic-latin-ext.woff2.

Run: uv run --with 'fonttools[woff]' python scripts/build-newsreader.py <input folder> <output folder>
"""

import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

# What English prose on the site uses. Keep in step with the unicode-range in fonts.css.
BASIC = set(range(0x20, 0x7F)) | {
    0xA0, 0xA7, 0xA9, 0xB7, 0xD7, 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x2212,
}  # fmt: skip
# The italic ".ai" in the masthead, so the logo does not cost every page the whole italic.
# With the space, because browsers take a line's height from the font that has one.
MARK = set(map(ord, " .ai"))
WEIGHTS = (400, 700)
FEATURES = ["kern", "liga", "lnum", "tnum", "onum", "pnum", "ccmp", "locl", "mark", "mkmk", "calt", "rvrn"]


def cut(source: Path, target: Path, *, only: set[int] | None = None) -> None:
    """Write the characters in `only`, or everything outside the everyday set."""
    font = instancer.instantiateVariableFont(TTFont(source), {"wght": WEIGHTS})
    have = set(font.getBestCmap())
    options = subset.Options(layout_features=FEATURES, hinting=False, name_IDs=[0, 1, 2, 3, 4, 5, 6, 13, 14])
    cutter = subset.Subsetter(options)
    cutter.populate(unicodes=have & only if only else have - BASIC)
    cutter.subset(font)
    font.flavor = "woff2"
    font.save(target)


def main(source: Path, target: Path) -> None:
    target.mkdir(parents=True, exist_ok=True)
    for style in ("", "italic-"):
        cut(source / f"{style}latin.woff2", target / f"{style}basic.woff2", only=BASIC)
        for part in ("latin", "latin-ext"):
            cut(source / f"{style}{part}.woff2", target / f"{style}{part}.woff2")
    cut(source / "italic-latin.woff2", target / "mark.woff2", only=MARK)


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
