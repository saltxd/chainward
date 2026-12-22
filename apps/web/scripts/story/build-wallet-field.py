#!/usr/bin/env python3
"""Pack the TermiX decode's wallets and trades for the home page's scene.

Input:  the raw files behind deliverables/termix-on-chain (kept outside git, pass their folder)
Output: apps/web/public/story/termix-field.bin, little-endian:
          u32 wallets, u32 trades
          wallets x u8   bits 0-1 group (0 hires in circles, 1 looks like ordinary use, 2 in between),
                         bits 4-7 size step from the number of jobs
          wallets x u8   day of the first job, counted from 2026-07-03
          trades x (u16 buyer, u16 seller)   a fixed random sample of settled jobs
Wallets are ordered by first job, so an index says nothing about an address. No address is written.

Usage: python3 build-wallet-field.py <folder with flagged_wallets.csv and data/>
"""

import csv
import json
import math
import random
import struct
import sys
from collections import Counter
from datetime import date
from pathlib import Path

CIRCLES = {"A1", "A2", "B"}
ORDINARY = {"unflagged"}
TRADES = 2600
# The counts the published decode states. A different count means a different file.
PUBLISHED = {"wallets": 19_900, "circles": 18_862, "ordinary": 488}


def group(tier: str) -> int:
    if tier in CIRCLES:
        return 0
    return 1 if tier in ORDINARY else 2


def main(src: Path) -> None:
    with (src / "flagged_wallets.csv").open() as fh:
        rows = sorted(csv.DictReader(fh), key=lambda r: (r["first_seen_utc"], r["address"]))
    index = {(r["chain"], r["address"]): i for i, r in enumerate(rows)}
    groups = [group(r["tier"]) for r in rows]
    counts = Counter(groups)
    assert len(rows) == PUBLISHED["wallets"], len(rows)
    assert counts[0] == PUBLISHED["circles"], counts
    assert counts[1] == PUBLISHED["ordinary"], counts

    pairs: list[tuple[int, int]] = []
    for chain in ("base", "bsc"):
        with (src / "data" / f"{chain}_orders.jsonl").open() as fh:
            for line in fh:
                job = json.loads(line)
                if job["status"] != "settled" or not job.get("payee"):
                    continue
                a, b = index[(chain, job["client"])], index[(chain, job["payee"])]
                if groups[a] == 0 and groups[b] == 0:
                    pairs.append((a, b))
    sample = random.Random(20261221).sample(pairs, TRADES)

    start = date(2026, 7, 3)
    out = bytearray(struct.pack("<II", len(rows), len(sample)))
    for r, g in zip(rows, groups):
        jobs = int(r["jobs_as_buyer"]) + int(r["jobs_as_seller"])
        out.append(g | (min(15, round(math.log2(jobs + 1) * 2)) << 4))
    for r in rows:
        out.append((date.fromisoformat(r["first_seen_utc"][:10]) - start).days)
    for a, b in sample:
        out += struct.pack("<HH", a, b)

    dest = Path(__file__).resolve().parents[2] / "public" / "home" / "termix-field.bin"
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(out)
    print(f"{dest}: {len(out)} bytes, {dict(counts)}, {len(pairs)} trades to sample from")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
