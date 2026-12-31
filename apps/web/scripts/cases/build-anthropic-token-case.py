#!/usr/bin/env python3
"""Build the figures behind the "Anthropic" token case: src/cases/anthropic-token-220k-pool.data.json, and the transaction of
every trade in anthropic-token-220k-pool.trades.json, which a reader's browser only loads with the drawing opened.

Reads the first time, about a thousand questions to a public Base node: the pool's trades, the dollar payments of the two wallets
behind it and what one of them held, who signed the outsiders' trades and who got their tokens, and every dollar the 198 small
traders were given. What the two wallets that paid them sent on Oct 3 comes from Amazon's public copy of Base.
Stops without writing if these don't match each other, or the article.

Usage: uv run --with duckdb python build-anthropic-token-case.py <file to keep the answers in>
       (once that file has everything, plain python3 will do)
"""

import json
import re
import sys
import time
import urllib.request
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

WEB = Path(__file__).resolve().parents[2]
CASES = WEB / "src/cases"
ARTICLE = WEB.parents[1] / "deliverables/anthropic-token-220k-pool/decode.md"
NODE = "https://base.gateway.tenderly.co"
NODE_SPAN = 1_000  # the most blocks it answers in one call
USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"
POOL = "0x95b81e69cc6c2822af77d001278a054f2e318880"  # its first coin is USDC
OWNER = "0x017c6044af12d5ccbfd9c4ba3639b5557be2095d"
TRADER = "0x969f5efc408400048e921bd8d5b0a148167a77a9"
TOKEN = "0xf7b9cf4dab32ce42f1e08c05f561ccc0e7b44cea"
TOOL = "0xcaf22ce31298cf2bf1d152862f80216478ad7c67"  # the contract the trader and the 198 small traders went through
SWAP = "0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67"
TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"
FIRST, LAST = 53_330_400, 53_372_433  # from the owner's first dollars to the withdrawal: Oct 31, 12:35 to Nov 1, 11:56 UTC
PAID = (53_330_400, 53_333_100)  # the hour and a half of the large trades
GIFT = 0.0005  # ETH
DOLLARS = ((52_117_900, 52_119_300), (52_405_000, 52_405_900), (53_281_600, 53_282_800))  # three mornings the payers gave dollars away: Oct 3, 10 and 30
AMAZON = "https://aws-public-blockchain.s3.us-east-2.amazonaws.com/"
PAYERS = ("0xad119ceaeb022ccc6d420c0a0f83313343114d34", "0x5025208892b3da70d56d0ccb88c9676e75523d85")
LARGE = 1_000  # dollars: 620 trades are far above it, everything else is far below


def utc(block: int) -> str:
    """Base made a block every two seconds until block 53,556,127, on November 5, 2026. Everything here is older."""
    return datetime.fromtimestamp(1_686_789_347 + 2 * block, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def payment(p: dict) -> dict:
    return {"usd": round(p["usd"], 2), "at": utc(p["block"]), "tx": p["tx"]}


def ask(method: str, params: list) -> list:
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    answer: object = None
    for wait in (2, 4, 8, 16, 0):
        time.sleep(0.4)
        try:
            request = urllib.request.Request(NODE, body, {"content-type": "application/json", "user-agent": "chain-reader/1.0"})
            answer = json.load(urllib.request.urlopen(request, timeout=30))
            if "result" in answer:
                return answer["result"]
        except OSError as error:
            answer = error
        time.sleep(wait)
    raise SystemExit(f"node: {answer}")


def logs(first: int, last: int, **what: object) -> list[dict]:
    return [log for low in range(first, last + 1, NODE_SPAN)
            for log in ask("eth_getLogs", [{**what, "fromBlock": hex(low), "toBlock": hex(min(low + NODE_SPAN - 1, last))}])]


def wide(address: str) -> str:
    return f"0x{address[2:]:0>64}"


def short(topic: str) -> str:
    return "0x" + topic[26:]


def read_trades() -> list[dict]:
    out = []
    for log in logs(FIRST, LAST, address=POOL, topics=[SWAP]):
        raw = int(log["data"][2:66], 16)
        usd = (raw - 2**256 if raw >= 2**255 else raw) / 1e6  # what the pool got: a purchase, or below zero a sale
        out.append({"block": int(log["blockNumber"], 16), "i": int(log["logIndex"], 16), "tx": log["transactionHash"],
                    "through": short(log["topics"][1]), "to": short(log["topics"][2]), "usd": usd})
    return sorted(out, key=lambda t: (t["block"], t["i"]))


def read_payments(wallets: tuple[str, ...], blocks: tuple[int, int]) -> list[dict]:
    out = {}
    for wallet in wallets:
        for topics in ([TRANSFER, wide(wallet)], [TRANSFER, None, wide(wallet)]):
            for log in logs(*blocks, address=USDC, topics=topics):
                key = (int(log["blockNumber"], 16), int(log["logIndex"], 16))
                out[key] = {"block": key[0], "tx": log["transactionHash"], "from": short(log["topics"][1]), "to": short(log["topics"][2]), "usd": int(log["data"], 16) / 1e6}
    return [out[k] for k in sorted(out)]


def total(rows: list[dict]) -> float:
    return round(sum(abs(r["usd"]) for r in rows), 2)


def is_tiny(trade: dict) -> bool:
    return trade["through"] == TOOL and trade["to"] not in (TRADER, OWNER)


def is_other(trade: dict) -> bool:
    return trade["through"] != TOOL and trade["to"] not in (TRADER, OWNER)


def read_signers(trades: list[dict]) -> dict[str, str]:
    return {tx: ask("eth_getTransactionByHash", [tx])["from"].lower() for tx in sorted({t["tx"] for t in trades if is_other(t)})}


def read_ends(trades: list[dict], signers: dict[str, str]) -> dict[str, str]:
    """Who got the tokens of each outside trade, or gave them. Often a service signs for that wallet."""
    ends = {}
    for tx, usd in {t["tx"]: t["usd"] for t in trades if is_other(t) and signers[t["tx"]] not in (TRADER, OWNER)}.items():
        moved = Counter()
        for log in ask("eth_getTransactionReceipt", [tx])["logs"]:
            if log["address"].lower() == TOKEN and log["topics"][0] == TRANSFER:
                moved[short(log["topics"][1])] -= int(log["data"], 16)
                moved[short(log["topics"][2])] += int(log["data"], 16)
        del moved[POOL]
        ends[tx] = (max if usd > 0 else min)(moved, key=moved.__getitem__)
    return ends


def read_sent() -> list[list]:
    """Everything the two payers sent on Oct 3 until half past noon: block, transaction, from, to, ETH, number, what it called."""
    import duckdb

    listing = urllib.request.urlopen(f"{AMAZON}?list-type=2&prefix=v1.1/sonarx/base/transactions/date=2026-10-03/", timeout=60).read().decode()
    files = [AMAZON + key for key in re.findall("<Key>([^<]*[.]parquet)</Key>", listing)]
    return duckdb.sql(f"""select block_number::int, transaction_hash, lower(from_address), lower(to_address), round(value::double, 12), nonce::int, substr(input, 1, 10)
        from read_parquet({files!r}) where block_number between 52117000 and 52121500 and lower(from_address) in {PAYERS} order by 1, 6""").fetchall()


def read_dollars() -> list[float]:
    """What the trader held before the first of those payments and after the last."""
    return [int(ask("eth_call", [{"to": USDC, "data": "0x70a08231" + wide(TRADER)[2:]}, hex(b)]), 16) / 1e6 for b in (PAID[0] - 1, PAID[1])]


def kept(file: Path) -> dict:
    """Each part is asked for once. A run that was stopped carries on where it was."""
    have = json.loads(file.read_text()) if file.exists() else {}
    parts = {
        "trades": read_trades,
        "paid": lambda: read_payments((TRADER, OWNER), PAID),
        "held": read_dollars,
        "signers": lambda: read_signers(have["trades"]),
        "ends": lambda: read_ends(have["trades"], have["signers"]),
        "dollars": lambda: [p for days in DOLLARS for p in read_payments(PAYERS, days) if p["usd"] >= 1],
        "sent": read_sent,
    }
    for part, read in parts.items():
        if part not in have:
            have[part] = read()
            file.write_text(json.dumps(have))
    return have


def main() -> None:
    have = kept(Path(sys.argv[1]))
    trades, paid, signers, ends = (have[k] for k in ("trades", "paid", "signers", "ends"))
    large = [t for t in trades if t["to"] == TRADER and abs(t["usd"]) > LARGE]
    # It signed one more trade that went through somebody else's contract.
    trader = [t for t in trades if t["to"] == TRADER or signers.get(t["tx"]) == TRADER]
    owner = [t for t in trades if t["to"] == OWNER]
    tiny, outside = [t for t in trades if is_tiny(t)], [t for t in trades if is_other(t) and signers[t["tx"]] not in (TRADER, OWNER)]
    assert len(trader) + len(owner) + len(tiny) + len(outside) == len(trades), "a trade that is nobody's, or counted twice"
    into = [p for p in paid if p["from"] == TRADER and p["to"] == POOL]
    back = [p for p in paid if p["from"] == POOL and p["to"] == TRADER]
    lent = [p for p in paid if p["from"] == OWNER and p["to"] == TRADER]
    returned = [p for p in paid if p["from"] == TRADER and p["to"] == OWNER and p["usd"] > 1]

    # Every trade is one of the payments, to the cent.
    by_tx = {p["tx"]: p["usd"] for p in into} | {p["tx"]: -p["usd"] for p in back}
    assert all(abs(by_tx[t["tx"]] - t["usd"]) < 0.01 for t in large), "a trade without its payment"
    # What the trader held, payment by payment. It ends on what the node says, so none is missing.
    held = most = have["held"][0]
    for p in paid:
        held += p["usd"] * ((p["to"] == TRADER) - (p["from"] == TRADER))
        most = max(most, held)
    assert abs(held - have["held"][1]) < 0.01, "a payment is missing"
    # How long its money was away: until the next payment back, and two trades can share a block, so by their order in it.
    away = {p["tx"]: 2 * (next(b for b in paid[i:] if b in back)["block"] - p["block"]) for i, p in enumerate(paid) if p in into}

    # Oct 3: the first wallet fills the two payers. Each of them sends a dollar to 500 new wallets, then 0.0005 ETH to the same 500, then the rest back.
    mornings = [[p for p in have["dollars"] if low <= p["block"] <= high] for low, high in DOLLARS]
    filled = [[p for p in morning if p["from"] == OWNER] for morning in mornings]
    gave = [[p for p in morning if p["from"] in PAYERS and p["to"] != OWNER] for morning in mornings]
    given = [{p["to"]: p["from"] for p in morning} for morning in gave]
    assert all(p["usd"] == 1 for morning in gave for p in morning) and [len(g) for g in given] == [len(g) for g in gave], "not a dollar each, or a wallet paid twice in a morning"
    for payer in PAYERS:
        sent = sorted((row for row in have["sent"] if row[2] == payer), key=lambda row: row[5])
        ones, gifts, rest = ([row for row in sent if test(row)] for test in (lambda r: r[3] == USDC, lambda r: r[4] == GIFT, lambda r: r[3] == OWNER))
        assert [row[5] for row in sent] == list(range(len(sent))) and len(ones) + len(gifts) + len(rest) == len(sent) and rest == sent[-1:], "the payer sent something else"
        assert sorted(row[3] for row in gifts) == sorted(w for w, by in given[0].items() if by == payer) and len(gifts) == len(ones), "ETH for others than the dollars"
    # The small traders are some of them, and exactly the ones that got two more dollars, always from the same payer.
    each = Counter(t["to"] for t in tiny)
    assert set(each) < set(given[0]) and all(set(g) == set(each) and all(given[0][w] == by for w, by in g.items()) for g in given[1:]), "paid later by the other payer, or not at all"
    # Outsiders by who got the tokens or gave them, not by who signed.
    assert set(ends) == {t["tx"] for t in outside} and not set(ends.values()) & {TRADER, OWNER, *PAYERS, *given[0]}, "one of the group among the outsiders"

    net = sum(t["usd"] for t in outside)
    article = ARTICLE.read_text()
    for figure in (f"{len(trades):,} swaps", f"${total(trades):,.0f}", f"${total(trader):,.0f}", f"${total(outside):,.0f}", f"${net:,.0f}", f"${most:,.2f}", f"{len(set(ends.values()))} wallets"):
        assert figure in article, f"the article doesn't say {figure}"

    first = next(p for p in paid if p["to"] == OWNER and p["usd"] > 200_000)
    start = large[0]["block"]
    data = {
        "trades": [[2 * (t["block"] - start), round(t["usd"], 2)] for t in large],
        "totals": {"trades": len(trades), "usd": total(trades), "traderTrades": len(trader), "traderUsd": total(trader), "largeUsd": total(large),
                   "traderSmall": len(trader) - len(large), "traderSmallUsd": round(total(trader) - total(large), 2), "ownerTrades": len(owner), "ownerUsd": total(owner)},
        "loop": {"in": len(into), "inUsd": total(into), "back": len(back), "backUsd": total(back), "longestSeconds": max(away.values()),
                 "middleSeconds": sorted(away.values())[len(away) // 2], "had": round(have["held"][0], 2), "most": round(most, 2),
                 "got": payment(first), "lent": [payment(p) for p in lent], "returned": [payment(p) for p in returned]},
        "crowd": {"wallets": len(each), "paidBy": [[p, sum(given[0][w] == p for w in each)] for p in PAYERS], "ofPaid": len(given[0]), "trades": len(tiny), "usd": total(tiny), "least": min(each.values()), "most": max(each.values()),
                  "mornings": [{"at": utc(g[0]["block"]), "last": utc(g[-1]["block"]), "wallets": len(g), "filled": [payment(p) for p in f]} for g, f in zip(gave, filled)],
                  "outsiders": len(set(ends.values())), "outsideTrades": len(outside), "outsideUsd": total(outside), "outsideNet": round(net, 2)},
        "first": utc(start),
        "last": utc(large[-1]["block"]),
    }
    print(json.dumps({k: v for k, v in data.items() if k != "trades"}, indent=1), len(data["trades"]))
    (CASES / "anthropic-token-220k-pool.data.json").write_text(json.dumps(data, separators=(",", ":")) + "\n")
    (CASES / "anthropic-token-220k-pool.trades.json").write_text(json.dumps([[t["tx"], away.get(t["tx"])] for t in large], separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
