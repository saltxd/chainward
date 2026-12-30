import { Fragment } from 'react';
import type { ThreadCase, TwinWallet } from '@/cases/types';
import type { ExplorerChain } from '@/lib/explorer';
import { count, dollars, wholeDollars } from '@/lib/money';
import { TxLink } from './TxLink';
import { WalletChip } from './WalletChip';
import './evidence.css';

const clock = (iso: string) => iso.slice(11, 19);
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });

function Wallet({ w, chain, side }: { w: TwinWallet; chain: ExplorerChain; side: 'left' | 'right' }) {
  return (
    <div className={`tw-wallet tw-wallet--${side}${w.sent ? ' is-cashed' : ''}`}>
      <WalletChip value={w.address} chain={chain} />
      <p>
        got{' '}
        {w.got.map((p, i) => (
          <Fragment key={p.tx}>
            {i > 0 && ', then '}
            <TxLink hash={p.tx} chain={chain}>
              {dollars(p.usd)}
            </TxLink>{' '}
            at <span className="mono">{clock(p.at)}</span>
          </Fragment>
        ))}
      </p>
      {w.sent && (
        <p className="tw-out">
          sent{' '}
          <TxLink hash={w.sent.tx} chain={chain}>
            {dollars(w.sent.usd)}
          </TxLink>{' '}
          to the collecting wallet
        </p>
      )}
    </div>
  );
}

/** The proof at arm's length: two threads of the drawing with every wallet and payment named. */
export function Twins({ file }: { file: ThreadCase }) {
  const { twins, linked } = file;
  return (
    <figure className="ev tw" id="wallet-by-wallet">
      <figcaption className="ev-head">
        <h2 className="ev-verdict ev-verdict--small press-display">{twins.verdict}</h2>
        <p className="ev-text">{twins.text}</p>
      </figcaption>
      <ol className="tw-rows">
        {twins.rows.map((row) => (
          <li key={row.left.address}>
            <Wallet w={row.left} chain={linked.chain} side="left" />
            <div className="tw-rung">
              <b>{wholeDollars(row.usd)}</b>
              <span>
                {count(row.jobs)} jobs between them, from {day(row.left.got[0]!.at)}
              </span>
            </div>
            <Wallet w={row.right} chain={linked.chain} side="right" />
          </li>
        ))}
      </ol>
      <p className="ev-text tw-more">
        These are {twins.rows.length * 2} of the {linked.wallets} wallets. Times are UTC.
      </p>
    </figure>
  );
}
