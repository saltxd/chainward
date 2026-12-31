import { anthropicToken as file } from '@/cases/anthropic-token-220k-pool';
import data from '@/cases/anthropic-token-220k-pool.data.json';
import rows from '@/cases/anthropic-token-220k-pool.trades.json';
import { count, dollars } from '@/lib/money';
import { when, type Spot } from './spots';
import { WHEEL_TALL, WHEEL_WIDE, drawWheel } from './wheel';

/** Every trade of the wheel with its transaction. A browser loads this file only when somebody opens the drawing. */
export function everyTrade(): Spot[] {
  const { trades, money } = file.wheel;
  const drawn = { wide: drawWheel(trades, money.usd, WHEEL_WIDE), tall: drawWheel(trades, money.usd, WHEEL_TALL) };
  const start = Date.parse(data.first);
  return trades.map((usd, i) => {
    const [tx, away] = rows[i] as [string, number | null];
    const at = new Date(start + data.trades[i]![0]! * 1000).toISOString();
    return {
      id: `trade-${i + 1}`,
      title: `Trade ${i + 1} of ${count(trades.length)}`,
      quiet: true,
      at: { wide: drawn.wide.places[i]!, tall: drawn.tall.places[i]! },
      size: { wide: drawn.wide.radii[i]!, tall: drawn.tall.radii[i]! },
      node: money.trader,
      lines: [{ before: usd < 0 ? 'Sold for' : 'Bought for', amount: dollars(Math.abs(usd)), after: when(at), tx }],
      text: away === null ? undefined : `The money was back ${away} seconds later.`,
      next: i + 1 < trades.length ? { id: `trade-${i + 2}`, text: 'The next trade' } : undefined,
    };
  });
}
