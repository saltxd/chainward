#!/usr/bin/env python3
"""Pack one random draw of the TermiX decode's wallets for the home page's "two ends" section.

The section lets a visitor check more and more wallets of one program. A linked wallet shows
only once a wallet it traded with has been checked too, so a small spot check misses most.

Input:  the raw files behind deliverables/termix-on-chain (kept outside git, pass their folder)
Output: apps/web/public/story/two-ends.bin, little-endian:
          u32 wallets, u32 pairs
          wallets x u8            1 if the decode counts it among the 18,862 that paid each other
          pairs x (u16, u16)      the two ends of a pair that settled a job, later wallet second,
                                  ordered by that later wallet: the pairs inside the first n
                                  wallets are always the first ones in the file
The draw is a random order of all 19,900 wallets, cut after WALLETS. Of DRAWS such draws the file
holds the one closest to their average at every size in SIZES, so the page can't rest on a lucky
one. No address is written.

Usage: python3 build-two-ends.py <folder with flagged_wallets.csv and data/>
"""

import csv
import json
import random
import struct
import sys
from collections import defaultdict
from pathlib import Path

CIRCLES = {"A1", "A2", "B"}
WALLETS = 2000
DRAWS = 300
SIZES = (10, 50, 100, 250, 500, 1000, WALLETS)
PUBLISHED = {"wallets": 19_900, "circles": 18_862}


def showing(draw: list[int], circles: list[bool], partners: dict[int, set[int]]) -> tuple[int, int]:
    """Of the wallets drawn: how many are linked, and how many of those have a partner in the draw."""
    drawn = set(draw)
    linked = [w for w in draw if circles[w]]
    return len(linked), sum(1 for w in linked if partners[w] & drawn)


def main(src: Path) -> None:
    with (src / "flagged_wallets.csv").open() as fh:
        rows = sorted(csv.DictReader(fh), key=lambda r: (r["first_seen_utc"], r["address"]))
    index = {(r["chain"], r["address"]): i for i, r in enumerate(rows)}
    circles = [r["tier"] in CIRCLES for r in rows]
    assert len(rows) == PUBLISHED["wallets"], len(rows)
    assert sum(circles) == PUBLISHED["circles"], sum(circles)

    partners: dict[int, set[int]] = defaultdict(set)
    for chain in ("base", "bsc"):
        with (src / "data" / f"{chain}_orders.jsonl").open() as fh:
            for line in fh:
                job = json.loads(line)
                if job["status"] != "settled" or not job.get("payee"):
                    continue
                a, b = index[(chain, job["client"])], index[(chain, job["payee"])]
                if a != b and circles[a] and circles[b]:
                    partners[a].add(b)
                    partners[b].add(a)

    draws = [random.Random(seed).sample(range(len(rows)), WALLETS) for seed in range(DRAWS)]
    counts = [[showing(d[:n], circles, partners) for n in SIZES] for d in draws]
    usual = [[sum(c[k][j] for c in counts) / DRAWS for j in (0, 1)] for k in range(len(SIZES))]
    # Distance in standard deviations of a count, so 10 wallets weigh as much as 2,000.
    off = [sum((got - avg) ** 2 / max(avg, 0.5) for g, u in zip(c, usual) for got, avg in zip(g, u)) for c in counts]
    best = off.index(min(off))
    draw = draws[best]
    for n, got, avg in zip(SIZES, counts[best], usual):
        print(f"{n:>5} checked: draw {best} has {got}, average ({avg[0]:.1f}, {avg[1]:.1f})")

    place = {w: i for i, w in enumerate(draw)}
    pairs = sorted(
        ((place[p], i) for i, w in enumerate(draw) for p in partners[w] if place.get(p, WALLETS) < i),
        key=lambda pair: (pair[1], pair[0]),
    )

    out = bytearray(struct.pack("<II", WALLETS, len(pairs)))
    out += bytes(circles[w] for w in draw)
    for a, b in pairs:
        out += struct.pack("<HH", a, b)
    dest = Path(__file__).resolve().parents[2] / "public" / "story" / "two-ends.bin"
    dest.write_bytes(out)
    print(f"{dest}: {len(out)} bytes, {len(pairs)} pairs")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
