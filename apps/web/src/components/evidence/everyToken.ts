import { onePot as file } from '@/cases/one-pot-22-billion';
import rows from '@/cases/one-pot-22-billion.tokens.json';
import { count, dollars, wholeDollars } from '@/lib/money';
import { when, type Spot } from './spots';
import { STRAND_TALL, STRAND_WIDE, string } from './strand';

type Row = [token: string, last: string, trades: number, usd: number, at: string, tx: string, given: number, before: number, small: number, outsiders: number | string, paid: string | null, english: string | null];

const plural = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' });

/** " within 2 hours". A few were traded for a moment, and once more weeks later. */
function span(trades: number, first: string, last: string): string {
  if (trades === 1) return '';
  const minutes = Math.max(1, Math.round((Date.parse(last) - Date.parse(first)) / 60_000));
  if (minutes > 72 * 60) return `, between ${day(first)} and ${day(last)}`;
  return ` within ${minutes < 100 ? plural(minutes, 'minute', 'minutes') : plural(Math.round(minutes / 60), 'hour', 'hours')}`;
}

/** Who else held it or traded it. One or two outsiders aren't counted, and what they paid is given only as a band, to protect them. */
function crowd(given: number, before: number, small: number, outsiders: number | string, paid: string | null): string[] {
  return [
    given ? `${count(given)} addresses were given it${before ? ' before the first trade' : ''}.` : 'We saw no gifts of it.',
    small ? `${plural(small, 'small wallet', 'small wallets')} of the group traded it too.` : '',
    outsiders ? `${typeof outsiders === 'string' ? outsiders : count(outsiders)} outsiders traded it${paid ? ` and paid ${paid} together` : ''}.` : 'We saw no outsider trade it.',
  ];
}

/** Every token of the thread, with what happened to it. A browser loads this file only when somebody opens the drawing. */
export function everyToken(): Spot[] {
  const { beads } = file.strand;
  const drawn = { wide: string(beads, STRAND_WIDE), tall: string(beads, STRAND_TALL) };
  return beads.map((bead, i) => {
    const [token, last, trades, usd, at, tx, given, before, small, outsiders, paid, english] = rows[i] as Row;
    const [wide, tall] = [drawn.wide.words[i]!, drawn.tall.words[i]!];
    return {
      id: `token-${i + 1}`,
      title: `${bead.name}${english ? ` (${english})` : ''}`,
      quiet: true,
      at: { wide: wide.middle, tall: tall.middle },
      size: { wide: wide.size / 2, tall: tall.size / 2 },
      half: { wide: wide.width / 2, tall: tall.width / 2 },
      node: { address: token, chain: 'base' },
      lines: [{ before: 'Largest trade', amount: dollars(usd), after: when(at), tx }],
      text: [
        `Token ${i + 1} of ${count(beads.length)}.`,
        `The group made ${plural(trades, 'trade', 'trades')} with it, for ${wholeDollars(bead.usd)}${span(trades, bead.at, last)}.`,
        ...crowd(given, before, small, outsiders, paid),
      ]
        .filter(Boolean)
        .join(' '),
      next: i + 1 < beads.length ? { id: `token-${i + 2}`, text: 'The next token' } : { id: 'end', text: 'The wallet that has the money now' },
    };
  });
}
