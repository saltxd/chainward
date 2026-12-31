---
title: "A Token Named 'Anthropic' Showed $55.7M of Volume. One Wallet Was Behind 99.99% of It."
subtitle: "Trackers showed $10.3M of liquidity and $55.7M of volume. The real USDC was $220k, and the wallet that had put it in took it out again on Nov 1."
plain: "Before you buy a token because its chart shows millions in volume, read this. On this Base token, one wallet did 99.99% of the trading. The only real dollars in its pool, about $220k, sat far below the price, out of any seller's reach. The wallet that put them in took them out on Nov 1. Outside buyers paid in about $890."
date: "2026-11-01"
slug: "anthropic-token-220k-pool"
seoTitle: "Anthropic Token on Base: $55.7M Volume, 99.99% One Wallet"
---

# A Token Named "Anthropic" Showed $55.7M of Volume. One Wallet Was Behind 99.99% of It.

On Nov 1, 2026, a token called "Anthropic" was trending on Base. Price trackers showed it with $10.3M of liquidity and $55.7M of trading in a day. We read the pool and the wallets around it. At 11:56 UTC the liquidity was withdrawn.

This is what the chain shows. All times are UTC. The token is `0xf7b9cf4dab32ce42f1e08c05f561ccc0e7b44cea` ("Anthropic", 100,000,000,000 supply). It has no shown connection to the company of the same name; its only web presence is a Clanker launch page.

Short version:

- **The quoted liquidity was mostly the token priced against itself.** A tracker's "$10.3M" was about 99 billion of the token's own supply valued at its own price, plus roughly $220k of real USDC. Nearly all the real money in the pool was that $220k, and it was parked so far below the price that no seller could reach it. At our check about $36 was within reach.
- **One wallet was the trader on 99.99% of the volume.** Of $56,976,749 of swaps we read across the pool's life, `0x969f5efc…77a9` was the counterparty on $56,972,331 of it. It made 620 large trades with money the wallet behind the pool had handed it: $190,000 for the first 44, then $90,000 of that for the other 576. Outsiders' trades came to $1,503 (0.0026%).
- **198 of the traders got their dollars from the wallet behind the pool.** They made 2,932 trades of a cent or two. Each had been given its last dollar the day before the pool opened.
- **The $220k that was withdrawn went back to the wallet that had put it in.** `0x017c6044…2095d`, which pulled the USDC, had deposited that same $220,000.01 as liquidity the day before. It was not taken from buyers.
- **Real outside buyers paid in about $890.** Across the token's life, 70 wallets from outside the group paid a net $887 of USDC into the pool. When the pool was emptied, 53 of them still held tokens.
- **It is one of 20.** The same launch wallet created 20 Clanker tokens, reusing a few names: six called "Anthropic," three called "Claude," nine "Papertrade." At least five, including this one, ran the same pool-and-withdraw cycle; on Nov 1 fourteen others sat dormant with the supply parked.

---

## How the pool was built

The token was launched on 2026-10-28 08:25:17 (block 53,193,285) through the Clanker v4 factory `0xe85a59c6…83a9`, by the wallet `0xa83b4fca…5f92` (tx [`0x6d5a76d1…a6a7a`](https://base.blockscout.com/tx/0x6d5a76d1e0e9ff1d39e84a8ac8365770290f6715a26daad4310c1fa7a03a6a7a)). Clanker put the 100,000,000,000 supply into a Uniswap v4 pool. Three minutes later, at 08:28:43 (block 53,193,388), the full supply was withdrawn from that v4 pool back to the launch wallet (the Uniswap v4 PoolManager `0x498581ff…2b2b` transferred all 100B to `0xa83b…5f92`). That is why the original launch pool shows no supply and no volume: the supply had been taken out of it.

The token then sat for three days. On 2026-10-31 12:42:35 (block 53,330,604) the launch wallet sent all 100B to `0x017c6044…2095d`. Two minutes later that wallet began building a **new** pool: an Aerodrome Slipstream (concentrated-liquidity) USDC/Anthropic pool, `0x95b81e69…8880`, first liquidity at 12:44:39 (block 53,330,666). Positions are held through the "Slipstream Position NFT v1" manager `0xe1f8cd9a…8b53`.

Two kinds of liquidity went in, from the two cluster wallets `0x017c6044` and `0x969f5efc` (the USDC entirely from `0x017c6044`):

| Side | What went in | Where (tick range) | Relative to market |
|---|---|---|---|
| Token | ~99B Anthropic | at and just below the trading tick (~368,230) | sell-side, at market |
| USDC | $220,000.01 in four deposits (30k + 100k + 80k + 10k) | ticks 529,621 to 552,648 | a bid far below market |

The USDC was not placed where buyers and sellers trade. In this pool, higher ticks mean a far lower price per token, so the $220k sat as a standing bid roughly seven orders of magnitude below the trading price. It props up a tracker's liquidity figure but is not support a seller can reach at market. What was within reach was a few dollars that buyers had paid in. One of them sold tokens that were worth about $23 at the last price and got about $17 for them, and the price fell by about three quarters. The $220,000.01 of USDC itself reached `0x017c6044` the day before the pull, from `0xaa41f85e50a5b53889f01546d6c751ea9b7336a1` (block 53,330,476, 2026-10-31 12:38 UTC), minutes before the first deposit. That address is a pool too, of a token named "Papertrade": `0x017c6044` had just taken the money out of there.

> **Quoted vs real liquidity.** Trackers report a pool's "liquidity" as the dollar value of both sides at the current price. When one side is 99% of a token's own supply priced by itself, that figure is mostly circular. What matters to a seller is the real quote asset, here the USDC, and how much of it sits close to the price. Tracker: $10,292,746. Real USDC: ~$220,000. Within a seller's reach at our check: about $36.

## The volume was one wallet

At our check on 2026-11-01 05:38:57 (block 53,361,095), the pool held 98,999,852,217 Anthropic (98.9999% of supply) and $220,035.72 USDC, while GeckoTerminal showed $10,292,746 of liquidity, $55,740,915 of 24-hour volume and a $10.18M valuation.

We read every swap on the pool from its first block to the withdrawal: 3,704 swaps, $56,976,749 of gross volume (our window runs about 23 hours, slightly wider than the tracker's 24-hour snapshot, which is why it is a touch higher than $55.7M). Of that:

| Trader side | Gross USDC volume | Share |
|---|---:|---:|
| `0x969f5efc…77a9` (one wallet) | $56,972,331 | 99.99% |
| Other cluster wallet (`0x017c6044`) | $2,873 | 0.0050% |
| 198 small wallets, paid by the cluster | $43 | 0.0001% |
| 70 outside wallets | $1,503 | 0.0026% |

`0x969f5efc` received 89B of the token supply directly from `0x017c6044` (block 53,330,620), deposited much of the token-side liquidity itself, and moved tokens and USDC back and forth with `0x017c6044` throughout the setup. It was the counterparty on essentially every swap: it bought and it sold, against liquidity its own cluster had provided. With each large purchase the pool's USDC went up, and seconds later it was down again: $30,014 at 12:50:23 on Oct 31, $219,014 at 12:50:25, $30,010 at 12:50:33. So the volume climbed, and no money stayed.

### The same money, over and over

`0x017c6044af12d5ccbfd9c4ba3639b5557be2095d` used $190,000 of its $220,000.01 twice: first `0x969f5efc408400048e921bd8d5b0a148167a77a9` traded with it, then it became the pool's liquidity. The large USDC payments on Oct 31, in order:

| UTC | What moved | Amount |
|---|---|---:|
| 12:38:19 | to `0x017c6044` | [$220,000.01](https://basescan.org/tx/0x9b518bc1a7c4b27d158a5f7c58ca06bf1d75d82a319da19f1f6d3ed68311e2c1) |
| 12:44:39 | into the new pool, `0x95b81e69cc6c2822af77d001278a054f2e318880` | [$30,000.00](https://basescan.org/tx/0x2756c99ae529669f9f805e05ad7951daffd5892bb8bbf436579ed8f69fde8c21) |
| 12:50:01 | to `0x969f5efc` | [$190,000.00](https://basescan.org/tx/0x12628bd2fe622d9fb72c07170f3fec1b2a6f314afe9871636fe103e8043c531c) |
| 12:50:25 to 13:00:21 | 44 purchases of $189,000 each | $8,316,000.00 |
| 13:01:15 | back to `0x017c6044` | [$190,423.36](https://basescan.org/tx/0x4b9b12ad5eae4f15ca3fd56d7b1a82408a158f681ed8f3617c3e11d34175e11b) |
| 13:01:47 | into the pool | [$100,000.01](https://basescan.org/tx/0x464a9c0a8b33e011733dc8e7aed9c28251424f5393fea1870bd8d85bb52e601d) |
| 13:04:41 | to `0x969f5efc` | [$90,000.00](https://basescan.org/tx/0x5a8d9d39dfceaa11a6e8811af7c4acd324d580c9df920609f4fb339e63b98d72) |
| 13:04:49 to 13:59:49 | 288 purchases and 288 sales of about $84,500 each | $48,655,720.86 |
| 14:00:09 | back to `0x017c6044` | [$85,135.27](https://basescan.org/tx/0x829478163219c9e6cbcb98abb46c7df09eaf54005cb333450c5ea8255bccdf7a) |
| 14:00:37 | into the pool | [$80,000.00](https://basescan.org/tx/0x2bee979457e363d9d8486dc4cc4bfdf32d2b943fb03a3dd207cc8621f7ee17bf) |
| 14:00:53 to 14:01:37 | out of the pool to `0x017c6044`: trading fees, and a sale of tokens | $4,984.53 |
| 14:02:05 | into the pool | [$10,000.00](https://basescan.org/tx/0x75a2d8001a8c9e3f15e24363a186d11d859beecb283d5a3518000de44a2c7ef6) |

For the first 44 purchases, `0x969f5efc` bought tokens out of its own liquidity, and seconds later took that liquidity out again, with its $189,000 in it, trading fee included. The first round: [purchase](https://basescan.org/tx/0x3df0fbe3b691ccb5c90821d2c6edbf135d981922129727fce37386256d54603d), [liquidity out](https://basescan.org/tx/0x9bdd1daf51c9156be8e9c572e6694d254bb91362b5e1c587add4c36d2b86df0f), [money back](https://basescan.org/tx/0x919c3e9cbe31ec74e4769de453b13ea387d0a3adc3782ea345dbfa72d9b9e149). After that it bought and sold in turn.

After each of the 332 purchases, its money was back within 16 seconds. It never held more than $190,423.38 while it traded, and nothing was left when it was done. The second time it gave back $4,864.73 less than it got. That is the pool's trading fee of 0.01%, and `0x017c6044` [collected](https://basescan.org/tx/0xfd78ed0cee50cc0a6cd44b106985cef1117c65e393bd5f882f91e07ef40957f9) [it](https://basescan.org/tx/0xd1890e577674d8fe79933ecc9512cdac3cfac4b5c589ed3793a4c74a9fd94741) a minute later, half in dollars and half in tokens.

### 198 small traders got their money from the wallet that filled the pool

Of the 3,704 swaps, 2,932 are tiny: about a cent and a half each, $43.30 in all, by 198 wallets. In a list of traders they look like a crowd. Every one of them got its dollars from `0x017c6044`, by way of two wallets that never traded here.

On Oct 3 `0x017c6044` filled both of these:

- `0xad119ceaeb022ccc6d420c0a0f83313343114d34`, with [$500](https://basescan.org/tx/0xd3eaac34f65886e17f467c0241380231f7f3977622d5a03c80a650e9a1fbf9e2) and [0.3 ETH](https://basescan.org/tx/0x2e449312da07954dc44dd94d412747571a1b4424f19362791cded2f54896be32) (ETH is the coin that pays network fees)
- `0x5025208892b3da70d56d0ccb88c9676e75523d85`, with [$500](https://basescan.org/tx/0x4e1d96d17caed43118406b8ca7a7b3bb374ac5cedf1302e28faecb32d317afb8) and [0.28 ETH](https://basescan.org/tx/0x96ddf3e8fe5603c835be58bc494ba64413c65acf55b4b1cadd86d35e4e346580)

By 12:24 that day each of the two had sent exactly 1,001 transactions: $1 to each of 500 wallets, 0.0005 ETH to each of the same 500, and what was left of the ETH back to `0x017c6044` ([one](https://basescan.org/tx/0x73dd82f63285c16ef674a08a30f85c14edcfc8c2088ecaf878b72fb7a245c034), [the other](https://basescan.org/tx/0x59b4269db4594e1621ff36de49190c7ecae71f92f7c4bc8b54592c473d9ac3b3)). That makes 1,000 wallets, and the 198 are among them.

On Oct 10 ([one](https://basescan.org/tx/0x90da94235f6eb6b82449397f09e0a55eac35054d8bef39f39c1e8c61e0c25815), [the other](https://basescan.org/tx/0x29969ff584ebbe89c5e4699dc5552b4e983f6e1b234c97ca43cbc922b8b3bf1b)), and again on Oct 30, the day before this pool opened ([one](https://basescan.org/tx/0x3ca30ee888dc51b6b3b6e150670ffe38ce3255e9248b5d2f5d1d3617db6378f6), [the other](https://basescan.org/tx/0x38ccf77c141d57fc7a392b9ac6fb6d56ae044be9cdd922c3729771529be8766f)), `0x017c6044` gave the two $100 each. Within minutes exactly these 198 had another dollar each, 99 from one and 99 from the other.

The other 130 trades came to $1,502.55. Behind them are 70 wallets that got the tokens or gave them. None of the 70 is among the 1,000 that were paid, and no wallet of this group took part in those trades. We did not trace where each of the 70 got its money.

## Who actually put money in

Without the cluster and the 198 wallets it had paid, outsiders were on $1,503 of the $56.98M. Their purchases came to $1,195 and their sales to $308, so net they paid in **$887**.

So about **$890** of real outside money stayed in this pool. About half of what they spent was in buys under $50. Of the 70 wallets, 67 paid in more than they got out, and 53 still held tokens when the pool was emptied. They had paid $854 for those, net. After the withdrawal below, there is no pool left to sell them into.

## The withdrawal

At 11:56 UTC on 2026-11-01, four transactions, all sent by `0x017c6044`, emptied the pool:

| Time | Block | Removed | Tx |
|---|---|---|---|
| 11:56:17 | 53,372,415 | $10.11 USDC and 99,136 Anthropic | [`0x9d6b9e24…1957`](https://basescan.org/tx/0x9d6b9e2425a7d5944a605fa343f1b02c080aacc14a8656ecb4635adcbe8e1957) |
| 11:56:29 | 53,372,421 | $6.06 USDC and 89,999,945,169 Anthropic | [`0xabdab1f9…6179`](https://base.blockscout.com/tx/0xabdab1f958150afc18c5f2f917a9eb542fb7345083e442d1df49d37a2cbf6179) |
| 11:56:41 | 53,372,427 | 9,000,000,000 Anthropic | [`0xeb2018cb…13a0`](https://base.blockscout.com/tx/0xeb2018cb61953898e049f24d7439f95d58d92e759c4216a8da8e13b0f33d13a0) |
| 11:56:53 | 53,372,433 | $220,000.01 USDC | [`0xc733c04f…e2aa`](https://base.blockscout.com/tx/0xc733c04fe93866ad5a7aa8e7018a07aba11db9f1ee16387d61c7663c7778e2aa) |

That left about $0.0019 of USDC and no tokens in the pool. Thirty seconds later (block 53,372,451) the ~99B tokens were consolidated into `0x0efb3ae3…7793`, which then held 99,989,771,542 Anthropic, 99.9898% of the supply. The $220,000.01 of USDC was sent onward from `0x017c6044`, mostly to `0xb0f8d3d5…c01e` (~$220k) and back and forth with `0x969f5efc` (~$281k).

**Update, Nov 2:** `0xb0f8d3d5…c01e` is not a wallet. It is an Aerodrome pool pairing USDC with "Paper" (`0xe6f8fc5c…3e6c`), another of the same launcher's 20 tokens. `0x017c6044` sent it $30,000, $100,000.01 and $90,000 at blocks 53,372,540, 53,373,013 and 53,374,344, all within about an hour of the withdrawal, and on Nov 2 (02:30 UTC) the pool held $220,010.28 of USDC. The money pulled from this token now sits as the liquidity behind the next one.

**Update, Nov 2, 13:18 UTC:** it did not stay there. At block 53,418,070 (13:18:07 UTC), the same wallet, `0x017c6044`, withdrew $220,000.01 of USDC from the Paper pool through the same Slipstream position manager (tx [`0x5d9f8263…f9f9`](https://base.blockscout.com/tx/0x5d9f8263936fcea944b72f2b51fe02f6e70f0b9461184512df1ff590e770f9f9)), about 25 hours after the first withdrawal and about 7 hours 44 minutes after this page named the pool. The pool held $9.97 of USDC right after. The same $220,000 has now been withdrawn from two of the launcher's tokens.

## Whose money was it

This is worth stating plainly, because the natural headline ("$220k pulled") can overstate it. The $220,000.01 of USDC that was withdrawn is the same $220,000.01 that `0x017c6044` had added to the pool as liquidity the day before. On-chain, the same wallet put the USDC in and took it back out. It was not buyers' money sitting in the pool.

What outside buyers lost is about $890: most of it was paid for tokens that 53 wallets still held when there was no pool left to sell into. The $55.7M of volume and the $10.3M of liquidity were what a buyer saw on the chart. Very little real money had come in by the time of the withdrawal.

## Not just this token

The launch wallet `0xa83b…5f92` created **20 Clanker tokens** (read from the factory's creation events). A name says nothing about who is behind a token: anyone can type it in. The names repeat:

| Name on the token | Count |
|---|---:|
| Anthropic | 6 |
| Papertrade / Paper | 9 |
| Claude | 3 |
| 小小徐 | 2 |

On Nov 1, fourteen of the 20 were dormant: the full supply sat in the launch wallet. The other six had been activated. Five, including the token in this report, had their supply end up in the same consolidation wallet `0x0efb3ae3…7793` (99.99% to 100% on that day), the signature of liquidity having been added and then removed.

We traced a second one in full to confirm it is the same playbook. The other "Anthropic," `0xf2166d39…f7c9` (launched 2026-10-28, handed to `0x017c6044` on 2026-10-29 at block 53,242,281), was moved by the same `0x017c6044` into its own Aerodrome USDC pool `0x1d726fbde0…11c9`, traded by the same `0x969f5efc`, and consolidated into the same `0x0efb3ae3`. On Nov 1 that pool held $6.74 and 3 million dust tokens: drained. The three "Claude" tokens were launched on Nov 1 and had not been used when we looked.

## What to check before you buy a token like this

- **Compare quoted liquidity to the real quote asset.** If a pool's "liquidity" is mostly the token's own supply, look at the USDC or ETH on the other side, and at how close to the price it sits. Here it was about $220k against a quoted $10.3M, and about $36 of it was within a seller's reach.
- **Look at who is trading.** Volume made by one wallet buying and selling against its own liquidity is not demand. Here one wallet was the counterparty on 99.99% of it.
- **A long list of traders is not a crowd.** Here 198 wallets made 2,932 trades of a cent or two, with dollars that one wallet had handed out. Look at what the trades are worth, not how many there are.
- **A concentrated-liquidity pool can park its stablecoins far from the price.** Deep "liquidity" that sits well away from the market is not support you can hit.
- **Check every character of any address.** Look-alike addresses were sending dust around these wallets during the event.

## Limits

- We did not determine who controls these wallets, and we do not name any person. "Operator" here means the set of wallets linked by direct transfers.
- The $220k came out of the pool of an earlier token. This article goes no further back than that.
- Our volume window (pool creation to withdrawal, ~23h) is slightly wider than the tracker's 24-hour snapshot, so $56.98M and $55.7M are the same event measured over slightly different windows.
- "Outsiders" are the wallets that got the tokens of a trade or gave them, also where a service signed for them. The $887 is what they paid in minus what they took out.
- The same wallets did the same for tokens that another wallet had launched, for example [one named "Papertrade"](https://basescan.org/tx/0x0941dd3bcb1512e5ebd5f85d24dcd65f0fe2d7109120f86de3e9d010bef3db6d) on Oct 20. One operator with several launch wallets would look like this, and so would a trading service that launchers hire.
- "Pulled" and "withdrawn" describe on-chain transfers. We make no claim about intent.
- GeckoTerminal figures (liquidity, 24h volume, valuation) are that tracker's, read at our 05:39 check; every other number here is from a block or transaction on Base.

## How we checked, and a second pass on the big numbers

Everything from November was read from public Base RPC (`base-rpc.publicnode.com`): the pool's Mint, Burn and Swap logs, token transfers, and balances at specific blocks. Three headline numbers, each re-derived a second way:

- **$220k seeded equals $220k withdrawn.** The four USDC deposits sum to $220,000.01 (Mint logs). The withdrawal Burn returned $220,000.01 (Burn log, block 53,372,433). The wallet was funded with $220,000.01 beforehand (USDC transfer, block 53,330,476). And the pool's own USDC balance read $220,035.72 at 05:39 and $220,000.01 just before the pull (`balanceOf`). Four independent reads, one figure.
- **99.99% of volume, one wallet.** Summing swaps by recipient, `0x969f5efc` was on $56,972,290 of $56,976,749, and it signed one more sale of $40.81 that went through another contract. Counting any swap that touched an operator-cluster wallet, the share is 99.9973%. Both land at ~99.99%.
- **Outside money, $887.** Counted by who signed the trades and by who got the tokens, it is the same figure.

The drawings, the table of payments and the part about the 198 small traders came with the correction below. They were read from other public Base nodes, and checked against each other: each of the 620 large trades is one of the USDC payments, to the cent, and those payments end on the balance the node reports. What the two paying wallets sent on Oct 3 comes from Amazon's public copy of Base.

*Corrected December 31, 2026: this piece first counted a sale of $40.81 by `0x969f5efc` as an outsider's. Outsiders' trades come to $1,503, not $1,543, and they paid in about $890, not $850. It also called the $220,000 cashable, which it was not for a seller, and said the pool's USDC barely moved, which was true between the large trades, not during them. The finding does not change.*
