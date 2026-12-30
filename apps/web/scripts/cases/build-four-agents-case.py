#!/usr/bin/env python3
"""Build the figures behind the "Four Agents, One Wallet" case (src/cases/four-agents-one-wallet.data.json).

Reads every USDC transfer of the four agents from a public Base node, and the buyer lists Virtuals
published for them. Stops without writing if the two disagree with each other or with the article.

The article leaves the buyers' addresses out, so the output carries only how many there are.

Usage: python3 -I build-four-agents-case.py <folder with the saved buyer lists> <file to keep the node's answers in>
The node allows about three questions a second, so the first run takes ten minutes. A run that is
stopped goes on where it was.
"""

import json
import re
import sys
import time
import urllib.request
from collections import defaultdict
from datetime import UTC, datetime
from pathlib import Path

WEB = Path(__file__).resolve().parents[2]
OUT = WEB / "src/cases/four-agents-one-wallet.data.json"
ARTICLE = WEB.parents[1] / "deliverables/four-agents-one-wallet/decode.md"
NODE = "https://base.gateway.tenderly.co"
NODE_SPAN = 1_000  # the most blocks it answers in one call
FIRST, LAST = 42_896_527, 43_890_127  # the article's window: 2026-03-04 to 2026-03-27 UTC
USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"
TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"
PAYMENTS = "0xef4364fe4487353df46eb7c811d4fac78b856c7f"
PRIZES = "0xd4d1e8f000bce71b2fe89d59989fcd2cd5128275"
OWNER = "0x476fff09a555c223e98c1e8571676fcca7af9849"
JOBS = "0xa6c9ba866992cfd7fd6460ba912bfa405ada9df0"
# Name, ACP ID, wallet, token. The token and its owner are in Virtuals' March catalog.
AGENTS = [
    ("Synapse Robotics Network", "18347", "0x4b33758d85678ea86cd875af8caf318462268ba8", "0x895955650d64e36ddcc1a3c5a92674b651577e8a"),
    ("AutoForge AI", "18348", "0x566c096e1e7145eda1d96d0b7d580335c6e7120a", "0xbd574d1b3f8f03208e908f63386d49955d7b16c4"),
    ("MechaMind Protocol", "18349", "0x3d4f1bdbd22c8db893af3f0f15ab486b46e75aa2", "0xbebb72a9eb3ee1e8bb3710441d83af72a7b801d8"),
    ("RoboSphere Network", "18350", "0xc4ac3248ac70787aebdc4ad165cae5d237057725", "0x0c5430d4bf0d01f20158d980ba531fb606b646b5"),
]
LAUNCHES = (42_925_700, 42_926_300)

Transfer = list  # block, tx, log index, from, to, raw amount


def utc(block: int) -> str:
    """Base makes a block every two seconds, and has since its first."""
    return datetime.fromtimestamp(1_686_789_347 + 2 * block, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def usd(raw: int) -> float:
    return round(raw / 1e6, 2)


def ask(method: str, params: list) -> object:
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    answer: object = None
    for wait in (2, 4, 8, 16, 30, 0):
        time.sleep(0.3)
        try:
            request = urllib.request.Request(NODE, body, {"content-type": "application/json", "user-agent": "chain-reader/1.0"})
            answer = json.load(urllib.request.urlopen(request, timeout=30))
            if "result" in answer:
                return answer["result"]
        except OSError as error:
            answer = error
        time.sleep(wait)
    raise SystemExit(f"node: {answer}")


def read_transfers(kept: Path) -> list[Transfer]:
    have: dict[str, list[Transfer]] = json.loads(kept.read_text()) if kept.exists() else {}
    wallets = [f"0x{a[2][2:]:0>64}" for a in AGENTS]
    todo = [(way, start) for way in "oi" for start in range(FIRST, LAST + 1, NODE_SPAN) if f"{way}{start}" not in have]
    for n, (way, start) in enumerate(todo):
        topics = [TRANSFER, wallets] if way == "o" else [TRANSFER, None, wallets]
        logs = ask("eth_getLogs", [{"address": USDC, "fromBlock": hex(start), "toBlock": hex(min(start + NODE_SPAN - 1, LAST)), "topics": topics}])
        have[f"{way}{start}"] = [
            [int(x["blockNumber"], 16), x["transactionHash"], int(x["logIndex"], 16), f"0x{x['topics'][1][26:]}", f"0x{x['topics'][2][26:]}", int(x["data"], 16)]
            for x in logs
        ]
        if n % 100 == 0 or n == len(todo) - 1:
            kept.write_text(json.dumps(have))
            print(f"{n + 1} of {len(todo)} questions asked", flush=True)
    return [list(row) for row in sorted({tuple(row) for rows in have.values() for row in rows})]


def launch_of(token: str) -> dict[str, str]:
    """The transaction that made the token: the first one its contract speaks in."""
    logs = ask("eth_getLogs", [{"address": token, "fromBlock": hex(LAUNCHES[0]), "toBlock": hex(LAUNCHES[1])}])
    first = min(logs, key=lambda x: (int(x["blockNumber"], 16), int(x["logIndex"], 16)))
    return {"at": utc(int(first["blockNumber"], 16)), "tx": first["transactionHash"]}


def buyers_of(lists: Path) -> tuple[dict[str, set[str]], dict[str, float]]:
    wallets: dict[str, set[str]] = defaultdict(set)
    spent: dict[str, float] = defaultdict(float)
    for _, acp, _, _ in AGENTS:
        for page in sorted(lists.glob(f"e[345]_a{acp}_p*.json")):
            for row in json.loads(page.read_text())["data"]["buyerLeaderboard"]:
                wallets[acp].add(row["walletAddress"].lower())
                spent[acp] += row["spendAmount"]
    return wallets, spent


def main(lists: Path, kept: Path) -> None:
    transfers = read_transfers(kept)
    wallets, spent = buyers_of(lists)
    crowd = set().union(*wallets.values())
    paid_all = set.intersection(*wallets.values())

    agents = []
    for name, acp, address, token in AGENTS:
        came = [t for t in transfers if t[4] == address]
        went = [t for t in transfers if t[3] == address]
        part = lambda rows, side, who: [t for t in rows if t[side] == who]
        paid, prizes = part(came, 3, PAYMENTS), part(came, 3, PRIZES)
        sweeps, jobs, back = part(went, 4, OWNER), part(went, 4, JOBS), part(went, 4, PAYMENTS)
        total = lambda rows: sum(t[5] for t in rows)
        if len(paid) + len(prizes) != len(came) or len(sweeps) + len(jobs) + len(back) != len(went):
            raise SystemExit(f"{name}: money from or to an address the article doesn't name")
        if total(came) != total(went):
            raise SystemExit(f"{name}: what came in is not what went out")
        # Virtuals keeps 20% of each job, so the agents got 80% of what the buyer lists say was spent.
        if abs(total(paid) / 1e6 - 0.8 * spent[acp]) > 0.01:
            raise SystemExit(f"{name}: the buyer lists and the chain disagree")
        if sweeps[-1][5] != prizes[-1][5] or not 0 < sweeps[-1][0] - prizes[-1][0]:
            raise SystemExit(f"{name}: the last payment to the owner is not the last prize")
        payment = lambda t: {"usd": usd(t[5]), "at": utc(t[0]), "tx": t[1]}
        agents.append({
            "name": name, "address": address, "launch": launch_of(token), "buyers": len(wallets[acp]),
            "paidUsd": usd(total(paid)), "prizesUsd": usd(total(prizes)), "prizes": len(prizes), "lastPrize": payment(prizes[-1]),
            "ownerUsd": usd(total(sweeps)), "sweeps": len(sweeps), "largestSweep": payment(max(sweeps, key=lambda t: t[5])), "lastSweep": payment(sweeps[-1]),
            "jobsUsd": usd(total(jobs)), "backUsd": usd(total(back)),
        })
        agents[-1]["raw"] = [total(paid), total(prizes), total(sweeps), total(jobs), total(back), prizes[-1][5]]
        agents[-1]["blocks"] = [prizes[-1][0], sweeps[-1][0]]

    raw = [sum(a["raw"][k] for a in agents) for k in range(6)]
    launches = sorted(datetime.fromisoformat(a["launch"]["at"]) for a in agents)
    totals = {
        "inUsd": usd(raw[0] + raw[1]), "paidUsd": usd(raw[0]), "prizesUsd": usd(raw[1]), "ownerUsd": usd(raw[2]), "jobsUsd": usd(raw[3]), "backUsd": usd(raw[4]),
        "sweeps": sum(a["sweeps"] for a in agents), "launchSeconds": int((launches[-1] - launches[0]).total_seconds()),
        # The last prize: how long each agent held it, and how far apart the four sent it on.
        "lastPrize": {
            "usd": usd(raw[5]), "longestHeldSeconds": max(2 * (sent - got) for got, sent in (a["blocks"] for a in agents)),
            "sentWithinSeconds": 2 * (max(a["blocks"][1] for a in agents) - min(a["blocks"][1] for a in agents)),
        },
    }
    for a in agents:
        del a["raw"], a["blocks"]
    article = ARTICLE.read_text()
    figures = [f"${totals[k]:,.2f}" for k in ("inUsd", "paidUsd", "prizesUsd", "ownerUsd", "jobsUsd", "backUsd")]
    figures += [f"${a[k]:,.2f}" for a in agents for k in ("paidUsd", "prizesUsd", "ownerUsd", "jobsUsd")]
    figures += [f"{len(crowd):,} distinct wallets", f"{len(paid_all):,} of the {len(crowd):,} paid all four agents", f"{sum(map(len, wallets.values())):,} entries"]
    words = re.sub(r"\*\*", "", article)
    missing = [x for x in figures if x not in words]
    if missing:
        raise SystemExit(f"not what the article says: {missing}")
    print(f"{len(transfers):,} transfers read, {len(figures)} figures agree with the article")

    data = {"totals": totals, "crowd": {"wallets": len(crowd), "paidAll": len(paid_all)}, "agents": agents}
    OUT.write_text(json.dumps(data, indent=1) + "\n")
    print(f"{OUT.name}: {OUT.stat().st_size:,} bytes")
    print(json.dumps(data, indent=1))


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
