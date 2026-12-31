import { asideWallets, bankr, ethFor, hubWallets, later, QUIET, sky, smallWallets, type TyingPayment, type Winner } from '@/cases/bankr-season-2';
import { count, wholeDollars } from '@/lib/money';
import { LookCloser } from './LookCloser';
import { when, type Line, type Spot, type Spots } from './spots';
import { STARS, dots, drawStars } from './stars';
import type { Shape } from './threads';
import type { Point } from './view';
import './evidence.css';

const { groups, small, loose } = bankr;

const drawn = { wide: drawStars(sky, STARS.wide), tall: drawStars(sky, STARS.tall) };

const WAYS: Record<TyingPayment['way'], [string, string]> = {
  got: ['Got', 'from the shared wallet'],
  sent: ['Sent', 'to the shared wallet'],
  club: ['Paid', 'for the membership'],
};
const line = ({ way, amount, at, all, tx }: TyingPayment, seconds?: number): Line => ({
  before: WAYS[way][0],
  amount,
  after: `${WAYS[way][1]}${seconds ? ` ${later(seconds)}` : `, ${when(at)}`}${all ? '. That was nearly all it had of it.' : ''}`,
  tx,
});

/** A card has room for the payments that say most: the membership, what came from the shared wallet, what emptied it. */
const ON_CARD = 6;
const weight = ({ way, all }: TyingPayment) => (way === 'club' ? 0 : way === 'got' ? 1 : all ? 2 : 3);
function telling(payments: TyingPayment[]): TyingPayment[] {
  const most = new Set([...payments].sort((a, b) => weight(a) - weight(b)).slice(0, ON_CARD));
  return payments.filter((p) => most.has(p));
}

/** In words like "about 3,150 dollars", to the nearest ten, or to the nearest one where ten would be a lot. */
export function aboutDollars(bnkr: number): string {
  const step = bnkr * bankr.price < 100 ? 1 : 10;
  return `about ${wholeDollars(Math.round((bnkr * bankr.price) / step) * step)}`;
}
const says = (w: Winner) =>
  [
    w.note,
    w.payments.length > ON_CARD && `The table on the page has all ${w.payments.length} of its payments.`,
    `It earned ${count(w.bnkr)} BNKR, ${aboutDollars(w.bnkr)}. ${w.claimed ? 'It has collected them.' : 'Not collected by December 30.'}`,
  ]
    .filter(Boolean)
    .join(' ');

/** What each shared wallet did, in a few sentences, for the page and for its card in the drawing. */
export const HUB_SAYS = [
  'It paid for 15 of their $20 memberships, which these rewards require. Between July 10 and 29 it sent each of the 15 about 0.012 ETH, and mostly within half a minute the $20 went out. 16 of the 20 sent it money too: about $340 in all, mostly fees from token launches.',
  'On July 14 three of them sent it ETH. On July 15 it sent ETH to the other three, and two of those paid for their $20 membership with it, within two minutes.',
];
const UNKNOWN = 'It could be one person, or a service that sets up accounts for others.';

const spots: Spot[] = groups.flatMap((group, g): Spot[] => {
  const size = group.wallets.length;
  return [
    {
      id: `hub-${g}`,
      title: `The wallet ${size} winners are tied to`,
      button: `${size} tied to it`,
      at: { wide: drawn.wide.hubs[g]!, tall: drawn.tall.hubs[g]! },
      size: { wide: 13, tall: 9.5 },
      node: { address: group.hub, chain: bankr.chain, digits: 6 },
      text: `${HUB_SAYS[g]} ${UNKNOWN}`,
      lines: [],
      next: { id: `${g}-0`, text: 'Open the first of its winners' },
    },
    ...group.wallets.map(
      (w, i): Spot => ({
        id: `${g}-${i}`,
        title: `Winner ${i + 1} of the group of ${size}`,
        button: String(i + 1),
        row: `Group of ${size}`,
        at: { wide: drawn.wide.winners[g]![i]!, tall: drawn.tall.winners[g]![i]! },
        size: { wide: 2.9, tall: 2.1 },
        node: { address: w.address, chain: bankr.chain, digits: 6 },
        text: says(w),
        lines: telling(w.payments).map((p) => line(p, ethFor(w, p)?.seconds)),
        next:
          i + 1 < size
            ? { id: `${g}-${i + 1}`, text: 'The next winner in this group' }
            : { id: `hub-${g}`, text: 'Back to the shared wallet' },
      }),
    ),
  ];
});

const oneTie = `One of ${loose.wallets} winners who are tied to another one, but not by enough to hold them. Friends pay each other too. We don't name them here.`;
/** The last of the loose ones are those whose tie leads off the list. */
const looseOnes = (from: number, to?: number) => ({ wide: drawn.wide.loose.slice(from, to), tall: drawn.tall.loose.slice(from, to) });

const openable: Spots = {
  spots,
  other: `One of the ${QUIET} winners we would pay.`,
  apart: [
    {
      at: { wide: drawn.wide.knots.flat(), tall: drawn.tall.knots.flat() },
      text: `One of ${smallWallets} winners in the ${small.length} small groups. More than a plain payment ties them. We only count them here. The full check lists every one.`,
    },
    {
      at: { wide: drawn.wide.aside, tall: drawn.tall.aside },
      text: 'One more winner on hold. A second wallet outside the list paid for its membership and for that of the winner it is tied to here. We only count it.',
    },
    { at: looseOnes(0, -loose.drawn.singles), text: oneTie },
    { at: looseOnes(-loose.drawn.singles), text: `${oneTie} The open circle is a wallet that is not on the list. Another winner has dealt with it too.` },
  ],
};

function Sky({ shape, label }: { shape: Shape; label: string }) {
  const { width, height } = STARS[shape];
  const d = drawn[shape];
  const [halo, core, ring] = shape === 'tall' ? [9.5, 4.8, 2.4] : [13, 6.5, 3.2];
  const pin = ([x, y]: Point) => ({ className: 'lw-pin', style: { transformOrigin: `${x}px ${y}px` } });
  return (
    <svg className={`lw-svg lw-svg--${shape} st-svg`} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
      <path className="st-quiet" d={dots(d.quiet)} />
      <path className="st-loose" d={d.looseTies} />
      <path className="st-asked" d={dots(d.loose)} />
      {d.off.map((at) => (
        <g {...pin(at)} key={at.join()}>
          <circle className="st-off" cx={at[0]} cy={at[1]} r={ring} />
        </g>
      ))}
      <path className="lw-glow" d={d.paid + d.ties} />
      <path className="lw-passed" d={d.paid + d.ties} />
      <path className="lw-wallets" d={dots([...d.winners, d.aside, ...d.knots].flat())} />
      {d.hubs.map((at) => (
        <g {...pin(at)} key={at.join()}>
          <circle className="lw-end-halo" cx={at[0]} cy={at[1]} r={halo} />
          <circle className="lw-end" cx={at[0]} cy={at[1]} r={core} />
        </g>
      ))}
    </svg>
  );
}

/** Every winner of the list as a dot, like a map of stars. The linked ones are the constellations. */
export function WinnersMap({ verdict }: { verdict: string }) {
  const sizes = groups.map((g) => g.wallets.length).join(' and ');
  const label = `${count(bankr.winners)} dots, one for each winner. ${QUIET} show nothing we would hold them for. ${hubWallets} stand around two shared wallets, ${sizes}, and ${asideWallets} more is tied to one of these. ${smallWallets} are tied in ${small.length} groups of two to five. ${loose.wallets} are tied to another winner, but not by enough to hold them.`;
  return (
    <LookCloser finding={bankr.slug} verdict={verdict} {...openable}>
      <Sky shape="wide" label={label} />
      <Sky shape="tall" label={label} />
    </LookCloser>
  );
}
