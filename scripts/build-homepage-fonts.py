"""Cut Albert Sans and Reddit Mono down for the home page (see apps/web/src/styles/fonts.css) and its share card.

Input: the variable TTF files from https://github.com/google/fonts, saved in one folder:
  ofl/albertsans/AlbertSans[wght].ttf  and  ofl/redditmono/RedditMono[wght].ttf

Run: uv run --with 'fonttools[woff]' python scripts/build-homepage-fonts.py <input folder> apps/web
Writes public/fonts/albert-sans-1/latin.woff2 and public/fonts/reddit-mono-1/latin.woff2, prints the numbers the
fallback faces in fonts.css are built from, and writes one light cut of each to assets/og-fonts: the share card's
renderer reads neither woff2 nor variable fonts. A changed web font needs a new folder number: they are cached for a year.
"""

import sys
from io import BytesIO
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

# Western European letters, so a visitor can type a name like "Zoë" and see it in one face.
LETTERS = set(range(0x20, 0x7F)) | set(range(0xA0, 0x100)) | {
    0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x2212,
}  # fmt: skip
# Reddit Mono carries counts, times, amounts and a few plain words.
NUMBERS = set(range(0x20, 0x7F)) | {0xA0, 0x2013, 0x2026, 0x2212}
WEIGHTS = (200, 500)
CARD_WEIGHT = 300
FEATURES = ["kern", "liga", "ccmp", "locl", "mark", "mkmk", "calt", "tnum", "zero"]


def cut(source: Path, target: Path, only: set[int], weight: tuple[int, int] | int) -> TTFont:
    # Saved and read back once: the instancer leaves out glyphs that don't vary, and the subsetter wants them listed.
    narrowed = BytesIO()
    instancer.instantiateVariableFont(TTFont(source, recalcTimestamp=False), {"wght": weight}).save(narrowed)
    font = TTFont(narrowed, recalcTimestamp=False)
    options = subset.Options(layout_features=FEATURES, hinting=False, name_IDs=[0, 1, 2, 3, 4, 5, 6, 13, 14])
    cutter = subset.Subsetter(options)
    cutter.populate(unicodes=set(font.getBestCmap()) & only)
    cutter.subset(font)
    font.flavor = "woff2" if target.suffix == ".woff2" else None
    target.parent.mkdir(parents=True, exist_ok=True)
    font.save(target)
    return font


def metrics(font: TTFont) -> str:
    """Letter width by how often each letter is used, and the line's height, as parts of the em."""
    often = "eeeeeeeeeeeetttttttttaaaaaaaaooooooooiiiiiiinnnnnnnsssssshhhhhhrrrrrrddddlllluuucccmmmwwwffggyyppbbvk"
    text = often + " " * 20
    em, cmap, width = font["head"].unitsPerEm, font.getBestCmap(), font["hmtx"]
    average = sum(width[cmap[ord(c)]][0] for c in text) / len(text) / em
    line = font["hhea"]
    return f"letter {average:.4f}  ascent {line.ascent / em:.4f}  descent {-line.descent / em:.4f}  gap {line.lineGap / em:.4f}"


def main(source: Path, target: Path) -> None:
    for name, folder, only in (
        ("AlbertSans[wght].ttf", "albert-sans-1", LETTERS),
        ("RedditMono[wght].ttf", "reddit-mono-1", NUMBERS),
    ):
        out = target / "public/fonts" / folder / "latin.woff2"
        font = cut(source / name, out, only, WEIGHTS)
        cut(source / name, target / "assets/og-fonts" / name.replace("[wght]", "-Light"), only, CARD_WEIGHT)
        regular = instancer.instantiateVariableFont(TTFont(source / name), {"wght": 400})
        print(f"{out}  {out.stat().st_size} bytes  {len(font.getBestCmap())} characters  {metrics(regular)}")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
