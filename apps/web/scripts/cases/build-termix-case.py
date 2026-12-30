#!/usr/bin/env python3
"""Build the figures behind the TermiX case (src/cases/termix-on-chain.data.json).

Reads the private wallet-level audit, works out one group (40 threads of wallets that start at one
account and end at one address), and reads every stablecoin transfer of that group again from a public
Base node. Stops without writing if the chain and the audit disagree.

The wallet list behind this decode is sold, so the output carries counts and shapes for the whole
group and addresses only for the two threads the page shows wallet by wallet.

Usage: python3 -I build-termix-case.py <folder of the TermiX audit>
"""

import csv
import json
import statistics
import sys
import time
import urllib.request
from collections import Counter, defaultdict
from datetime import UTC, datetime
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / "src/cases/termix-on-chain.data.json"
CLUSTER = "B0004"
USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"
TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"
FUNDER = "0xee7ae85f2fe2239e27d9c1e23fffe168d63b4055"
COLLECTOR = "0x3168c5a15d0eb262909254ce57ea82eca0b9dbf1"
# The decode counts transfers of $1 or more.
MIN_RAW = 1_000_000
NODE = "https://base.gateway.tenderly.co"
NODE_SPAN = 1_000  # the most blocks it answers in one call

Transfer = tuple[int, int, str, int, str, str, int]  # block, log index, tx, unix time, from, to, raw amount


def utc(ts: int) -> str:
    return datetime.fromtimestamp(ts, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def usd(raw: int) -> float:
    return round(raw / 1e6, 2)


def windows(blocks: list[int]) -> list[tuple[int, int]]:
    """The fewest calls that cover these blocks."""
    out: list[tuple[int, int]] = []
    for block in sorted(set(blocks)):
        if out and block - out[-1][0] < NODE_SPAN:
            out[-1] = (out[-1][0], block)
        else:
            out.append((block, block))
    return out


def read_logs(first: int, last: int, senders: list[str], receivers: list[str]) -> dict[tuple[str, int], tuple[str, str, int]]:
    pad = lambda xs: [f"0x{x[2:]:0>64}" for x in xs]
    query = {"fromBlock": hex(first), "toBlock": hex(last), "address": USDC, "topics": [TRANSFER, pad(senders), pad(receivers)]}
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "eth_getLogs", "params": [query]}).encode()
    for wait in (3, 6, 12, 0):
        try:
            request = urllib.request.Request(NODE, body, {"content-type": "application/json", "user-agent": "chain-reader/1.0"})
            answer = json.load(urllib.request.urlopen(request, timeout=30))
            break
        except OSError as error:
            if not wait:
                raise SystemExit(f"node: {error}") from error
            time.sleep(wait)
    if "error" in answer:
        raise SystemExit(f"node: {answer['error']}")
    time.sleep(0.4)
    return {
        (log["transactionHash"], int(log["logIndex"], 16)): (f"0x{log['topics'][1][26:]}", f"0x{log['topics'][2][26:]}", int(log["data"], 16))
        for log in answer["result"]
    }


def confirm(name: str, ours: list[Transfer]) -> None:
    chain: dict[tuple[str, int], tuple[str, str, int]] = {}
    for first, last in windows([t[0] for t in ours]):
        here = [t for t in ours if first <= t[0] <= last]
        chain |= read_logs(first, last, sorted({t[4] for t in here}), sorted({t[5] for t in here}))
    for t in ours:
        if chain.get((t[2], t[1])) != (t[4], t[5], t[6]):
            raise SystemExit(f"{name}: {t[2]} is not on the chain as recorded")
    print(f"{name}: {len(ours)} transfers, ${sum(t[6] for t in ours) / 1e6:,.2f}, all on the chain", flush=True)


def main(audit: Path) -> None:
    with (audit / "flagged_wallets.csv").open() as f:
        group = {r["address"] for r in csv.DictReader(f) if r["cluster_id"] == CLUSTER and r["chain"] == "base"}
    with (audit / "transfers_base.csv").open() as f:
        jobs = [j for j in csv.DictReader(f) if j["buyer"] in group or j["seller"] in group]
    rows: dict[tuple[str, int], Transfer] = {}
    for part in ("in", "out"):
        with (audit / f"data/base_wflow_{part}.jsonl").open() as f:
            for block, index, tx, ts, _token, sender, receiver, raw, _node in map(json.loads, f):
                rows[(tx, index)] = (block, index, tx, ts, sender, receiver, int(raw))
    transfers = sorted(rows.values())

    funding = [t for t in transfers if t[4] == FUNDER and t[5] in group]
    passed = [t for t in transfers if t[4] in group and t[5] in group]
    cashed = [t for t in transfers if t[4] in group and t[5] == COLLECTOR and t[6] >= MIN_RAW]
    elsewhere = [t for t in transfers if t[4] in group and t[5] not in group and t[5] != COLLECTOR and t[6] >= MIN_RAW]
    outside_in = [t for t in transfers if t[5] in group and t[4] not in group and t[4] != FUNDER and t[6] >= MIN_RAW]
    assert not outside_in, "money came in from somewhere else"
    assert all(j["buyer"] in group and j["seller"] in group for j in jobs), "a job left the group"

    for name, part in (("funding", funding), ("cash-out", cashed), ("passed on", passed)):
        confirm(name, part)
    confirm("sent elsewhere", elsewhere)

    # Every wallet that passed money on did so once, to one new wallet: the group is a set of threads.
    following = {t[4]: t for t in passed}
    assert len(following) == len(passed) == len({t[5] for t in passed})
    threads: list[list[str]] = []
    for first in dict.fromkeys(t[5] for t in funding):
        thread = [first]
        while thread[-1] in following:
            thread.append(following[thread[-1]][5])
        threads.append(thread)
    assert sum(map(len, threads)) == len(group)

    # Every wallet hired one other wallet, the one at the same place on a twin thread, and was hired back.
    place = {wallet: (n, k) for n, thread in enumerate(threads) for k, wallet in enumerate(thread)}
    pairs: dict[tuple[str, str], list[dict[str, str]]] = defaultdict(list)
    for job in jobs:
        pairs[tuple(sorted((job["buyer"], job["seller"]), key=place.__getitem__))].append(job)
    assert len(pairs) * 2 == len(group) and all(place[a][1] == place[b][1] for a, b in pairs)
    twins = sorted({(place[a][0], place[b][0]) for a, b in pairs})
    assert len(twins) * 2 == len(threads)

    # The funder is a custodian that others use too. How much of the group stays in one piece without it?
    parent = {w: w for w in [*group, COLLECTOR]}

    def root(w: str) -> str:
        while parent[w] != w:
            w = parent[w]
        return w

    for a, b in [(t[4], t[5]) for t in passed + cashed] + list(pairs):
        parent[root(a)] = root(b)
    without_funder = max(Counter(root(w) for w in group).values())

    first_paid: dict[str, Transfer] = {}
    for t in funding + passed:
        first_paid.setdefault(t[5], t)
    paid_out = {t[4]: t for t in cashed}
    gaps = [abs(first_paid[a][3] - first_paid[b][3]) for a, b in pairs]
    seconds = [(datetime.fromisoformat(j["settled_utc"]) - datetime.fromisoformat(j["created_utc"])).total_seconds() for j in jobs]
    burst = [t for t in funding if t[6] == 250_000_000 and t[3] >= 1_786_111_200]  # the decode's Aug 7, 14:08 to 16:17
    assert len(burst) == 38

    def wallet(address: str) -> dict[str, object]:
        gave = paid_out.get(address)
        got = [{"usd": usd(t[6]), "at": utc(t[3]), "tx": t[2]} for t in funding + passed if t[5] == address]
        row: dict[str, object] = {"address": address, "got": got}
        if gave:
            row["sent"] = {"usd": usd(gave[6]), "at": utc(gave[3]), "tx": gave[2]}
        return row

    left, right = threads[twins[0][0]], threads[twins[0][1]]
    shown = [
        {"left": wallet(a), "right": wallet(b), "jobs": len(pairs[(a, b)]), "usd": round(sum(float(j["budget_usd"]) for j in pairs[(a, b)]), 2)}
        for a, b in zip(left, right, strict=True)
    ]

    clusters = []
    with (audit / "clusters.csv").open() as f:
        for r in csv.DictReader(f):
            links = dict(part.split("=") for part in r["link_types"].split(";") if "=" in part)
            size = int(r["wallet_count"])
            clusters.append({
                "chain": r["chain"], "wallets": size, "jobs": int(r["buy_jobs"]), "usd": float(r["buy_volume_usd"]),
                "byTransfer": int(links.get("direct_transfer", 0)), "inBurst": int(links.get("exchange_withdrawal_burst", 0)),
                "atSignup": int(links.get("seeded_at_registration", 0)), "sameCashOut": int(links.get("shared_cashout_address", 0)),
                "shown": r["cluster_id"] == CLUSTER,
            })
    clusters.sort(key=lambda c: -c["usd"])

    budgets = defaultdict(int)
    for j in jobs:
        budgets[f"{float(j['budget_usd']):.2f}"] += 1
    data = {
        "group": {
            "wallets": len(group), "threads": len(threads), "twins": len(twins), "pairs": len(pairs),
            "jobs": len(jobs), "jobsUsd": round(sum(float(j["budget_usd"]) for j in jobs), 2),
            "paidOutUsd": round(sum(float(j["seller_received_usd"]) for j in jobs), 2),
            "feesUsd": round(sum(float(j["fee_usd"]) for j in jobs), 2),
            "jobsByBudget": dict(budgets), "jobSecondsMedian": statistics.median(seconds),
            "jobsUsdFirstFourDays": round(sum(float(j["budget_usd"]) for j in jobs if j["created_utc"] < "2026-08-11"), 2),
            "twinsWithin10s": sum(g <= 10 for g in gaps), "twinsWithin60s": sum(g <= 60 for g in gaps), "twinGapMedian": statistics.median(gaps),
            "tiedWithoutFunder": without_funder,
        },
        "funding": {"address": FUNDER, "usd": usd(sum(t[6] for t in funding)), "transfers": len(funding), "from": utc(funding[0][3]), "to": utc(funding[-1][3]),
                    "burst": {"wallets": len(burst), "usdEach": 250, "from": utc(burst[0][3]), "to": utc(burst[-1][3])}},
        "passed": {"transfers": len(passed), "usd": usd(sum(t[6] for t in passed)), "from": utc(passed[0][3]), "to": utc(passed[-1][3])},
        "cashOut": {"address": COLLECTOR, "wallets": len(paid_out), "usd": usd(sum(t[6] for t in cashed)), "from": utc(cashed[0][3]), "to": utc(cashed[-1][3]),
                    "seconds": cashed[-1][3] - cashed[0][3], "threads": len({place[t[4]][0] for t in cashed})},
        "elsewhere": {"wallets": len({t[5] for t in elsewhere}), "usd": usd(sum(t[6] for t in elsewhere))},
        # Twin threads side by side: how many wallets each has, and which of them paid the collecting wallet.
        "threads": [{"wallets": len(threads[n]), "cashed": [k for k, w in enumerate(threads[n]) if w in paid_out]} for pair in twins for n in pair],
        "shown": shown,
        "clusters": {"count": len(clusters), "top": [c for i, c in enumerate(clusters) if i < 5 or c["shown"]]},
    }
    OUT.write_text(json.dumps(data, indent=1) + "\n")
    print(f"{OUT.name}: {OUT.stat().st_size:,} bytes")
    print(json.dumps({k: v for k, v in data.items() if k not in ("threads", "shown")}, indent=1))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
