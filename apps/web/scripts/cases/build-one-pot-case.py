"""The figures behind the finding "one pot, $22.6 billion of trades": one line for each token, in the order of their first trade.

    uv run --with playwright python scripts/cases/build-one-pot-case.py <research folder>

The research folder isn't in this repo. In review/final it holds the count this page stands on: tokens.json (one line per token),
facts.json (the sums, which two counts made apart from each other agree on), page/most.json (the largest trade of every token, each
read again at a node) and page/not-repeated.json (names we don't repeat, and what stands in their place). This script picks what the page shows, measures every name in the site's own serif, and stops if the lines
don't add up to the sums.
"""
import asyncio
import base64
import csv
import datetime as dt
import json
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parents[2]
FROM = Path(sys.argv[1]) / 'review/final'
SLUG = 'one-pot-22-billion'
# Names that say something about a living person's private life. The address still lets anybody look one up.
NOT_REPEATED = json.loads((FROM / 'page/not-repeated.json').read_text())
# What a name says that a reader can't read, or reads wrong: every name in another script, and every look-alike.
ENGLISH = {'特斯拉股票': 'Tesla stock', '微软股票': 'Microsoft stock', '苹果股票': 'Apple stock', '谷歌股票': 'Google stock', '英伟达股票': 'Nvidia stock', '月之暗面': 'Moonshot AI', '特朗普': 'Trump', '长鑫科技': 'CXMT, a chip maker',
           '宇树科技': 'Unitree, a robot maker', '孙宇晨奖': 'Justin Sun prize', '女兒': 'daughter', '量子狗': 'quantum dog', '小小徐': 'little Xu', '牛逼': 'awesome, slang', '躺赢人生': 'winning at life lying down',
           '中国人能飞火箭': 'the Chinese can fly rockets', '牛来': 'here comes the bull', '牛来人生': 'the bull comes to life', '豹拉': 'leopard', '富贵': 'riches', '永生果蝇': 'immortal fruit fly', '1股=100000代币': '1 share = 100,000 tokens',
           '罗宾汉': 'Robin Hood', '闪兑': 'instant swap', '牛马': 'workhorse', '牛仔': 'cowboy', '孙小圣': 'little monkey king', '冲鸭': "let's go, slang", 'NVlDlA 3x Long': 'Nvidia, with two small L for the I', 'SpaceХ': 'SpaceX, with a Cyrillic letter at the end',
           'ΑΝΤ': 'in Greek letters', 'Claud': 'Claude, without its last letter', 'SPCX': 'short for SpaceX', 'SPCXB': 'short for SpaceX, with a B', '0xb200…5d7f': 'the address of another token', 'BVLW7v…pump': 'looks like an address on Solana'}


def moment(block: int) -> str:
    """Base made a block every 2 seconds until block 53,556,127 (2026-11-05 18:00:01 UTC), five a second since."""
    t = 1686789347 + 2 * block if block <= 53556127 else 1793901601 + (block - 53556127) / 5
    return dt.datetime.fromtimestamp(int(t), dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def block_at(iso: str) -> int:
    t = int(dt.datetime.fromisoformat(iso).timestamp())
    return 53556127 + (t - 1793901601) * 5


def shown(name: str) -> str:
    name = ' '.join(name.replace('\u200b', '').split())
    name = NOT_REPEATED.get(name, name)
    return f'{name[:6]}…{name[-4:]}' if len(name) > 30 else name


def together(outsiders: int, paid: float) -> str | None:
    """What outsiders paid for a token, only as a band, to protect them."""
    if outsiders < 3 or paid <= 0:
        return None
    return next((f'less than ${most:,}' for most in (100, 1000) if paid < most), 'more than $1,000')


async def widths(names: list[str]) -> dict[str, int]:
    from playwright.async_api import async_playwright

    font = base64.b64encode((HERE / 'public/fonts/newsreader-1/basic.woff2').read_bytes()).decode()
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel='chrome', headless=True)
        page = await browser.new_page()
        await page.set_content(f"<style>@font-face{{font-family:N;font-weight:400 700;src:url(data:font/woff2;base64,{font})}}span{{font:400 100px N,'PingFang SC',sans-serif;font-variation-settings:'opsz' 24;white-space:pre}}</style><span>x</span>")
        await page.evaluate("document.fonts.load('400 100px N')")
        assert 'loaded' in await page.evaluate("[...document.fonts].map((f) => f.status).join()"), 'the font did not load'
        got = await page.evaluate("(l) => { const s = document.querySelector('span'); return l.map((n) => { s.textContent = n; return Math.round(s.getBoundingClientRect().width); }); }", names)
        await browser.close()
    return dict(zip(names, got))


def add_up(rows: list[dict], facts: dict, most: dict, read: dict) -> None:
    """Stops unless the lines are the 902 tokens the sums were made of."""
    sums, cents = facts['totals'], lambda l: sum(round(x['usd'] * 100) for x in l)
    assert len({x['token'] for x in rows}) == len(rows) == sums['tokens']
    assert sum(x['trades'] for x in rows) == sums['trades']
    # Every line is rounded to the cent, so together they may be a few cents off.
    assert abs(cents(rows) - round(sums['dollars'] * 100)) < 50, cents(rows)
    for period, of in facts['periods'].items():
        mine = [x for x in rows if x['period'] == period]
        famous = [x for x in mine if x['famous']]
        assert len(mine) == of['tokens'] and [len(famous), round(cents(famous) / 100)] == facts['names']['famous'][period], period
    famous = [x for x in rows if x['famous']]
    assert [len(famous), round(cents(famous) / 100)] == facts['names']['famous']['whole']
    by_name = Counter(x['name'] for x in rows)
    for n in facts['names']['all']:
        mine = [x for x in rows if x['name'] == n['name']]
        assert by_name[n['name']] == n['tokens'] and abs(cents(mine) / 100 - n['usd']) < 1 and {x['famous'] for x in mine} == {n['famous']}, n['name']
    assert sum(x['small'] > 0 and x['smallMoreThanHalf'] for x in rows) == sums['tokens_where_small_wallets_are_more_than_half']
    assert sum(x['out'] == 0 for x in rows) == sums['tokens_without_an_outside_wallet']
    assert sum(x['gifts'] for x in rows) == sums['gifts'] and sum(x['gifts'] > 0 for x in rows) == sums['tokens_given']
    for x in rows:
        usd, block, _, wallet, _ = most[x['token']]
        assert 0 < usd <= x['usd'] + 0.01 and x['first'] <= moment(block)[:19].replace('T', ' ') <= x['last'] and wallet in {w['wallet'] for w in facts['trading_wallets']}, x['name']
        node = read[x['token']]
        assert node['block'] and node['usd'] and node['tok'] and node['ok'] and not node['private'], f"{x['name']}: the node says something else about its largest trade, or the page shows somebody private"
    assert max(v[0] for v in most.values()) == sums['largest_trade']['usd']


def main() -> None:
    rows, facts, most, read = (json.loads((FROM / f).read_text()) for f in ('tokens.json', 'facts.json', 'page/most.json', 'page/most-read.json'))
    rows.sort(key=lambda x: x['first'])
    add_up(rows, facts, most, read)
    names = {shown(x['name']) for x in rows}
    unread = [n for n in names if n not in ENGLISH and any(ord(c) > 0x24F for c in n.replace('…', ''))]
    assert not unread and not set(ENGLISH) - names, (unread, set(ENGLISH) - names)
    wide = asyncio.run(widths(sorted(names)))
    iso = lambda s: s.replace(' ', 'T') + 'Z'
    beads, tokens, listed = [], [], []
    for x in rows:
        name, (usd, block, tx, _, _) = shown(x['name']), most[x['token']]
        beads.append({'name': name, 'usd': round(x['usd']), 'width': wide[name], 'at': iso(x['first']), 'famous': x['famous']})
        # Given to so many addresses, all of it before the first trade or not.
        given = [x['given'], int(x['giftsBeforeFirstTrade'] == x['gifts'])] if x['gifts'] else [0, 0]
        tokens.append([x['token'], iso(x['last']), x['trades'], usd, moment(block), tx, *given, x['small'], 'One or two' if x['out'] in (1, 2) else x['out'], together(x['out'], x['paid']), ENGLISH.get(name)])
        pools = [p['address'] for p in x['pools'] if p['kind'] == 'pool'] + ['Uniswap v4'] * any(p['kind'].startswith('Uniswap v4') for p in x['pools'])
        listed.append([name, 'yes' if x['famous'] else 'no', x['token'], ' '.join(pools), x['period'], iso(x['first']), iso(x['last']), x['trades'], f"{x['usd']:.2f}", f'{usd:.2f}'])
    sums = facts['totals']
    data = {
        'beads': beads,
        'totals': {
            'tokens': len(rows), 'usd': round(sums['dollars']), 'trades': sums['trades'], 'famous': facts['names']['famous']['whole'][0], 'famousUsd': facts['names']['famous']['whole'][1],
            'days': sums['days_with_trades'], 'ofDays': sums['calendar_days'], 'atWork': round(sums['money_at_work']['middle'], -4), 'outsiders': sums['outside_wallets'],
        },
        'wallets': {'money': len(facts['money_wallets']['held_the_pot']), 'trading': len(facts['trading_wallets'])},
        'block': block_at(facts['as_of'].replace(' UTC', '+00:00')),
    }
    (HERE / f'src/cases/{SLUG}.data.json').write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n')
    (HERE / f'src/cases/{SLUG}.tokens.json').write_text(json.dumps(tokens, ensure_ascii=False, separators=(',', ':')) + '\n')
    # For anybody who wants to count again. Addresses of tokens and pools only: buyers and small wallets are not ours to publish.
    file = HERE / f'public/decodes/{SLUG}/tokens.csv'
    file.parent.mkdir(parents=True, exist_ok=True)
    # With the mark that tells Excel it is UTF-8: some names are Chinese or Greek.
    with file.open('w', newline='', encoding='utf-8-sig') as h:
        out = csv.writer(h)
        out.writerow(['name', 'famous_name', 'token', 'pools', 'period_of_first_trade', 'first_trade_utc', 'last_trade_utc', 'trades', 'usd_traded', 'largest_trade_usd'])
        out.writerows(listed)
    print(data['totals'], data['wallets'], data['block'])


main()
