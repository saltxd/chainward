import type { ThreadCase, NamedAddress } from '@/cases/types';
import { dollars } from '@/lib/money';
import { ringOfWallets } from './threads';
import { WalletChip } from './WalletChip';
import './evidence.css';

function End({ node }: { node: NamedAddress }) {
  return (
    <div className="mf-end">
      <i aria-hidden="true" />
      <WalletChip value={node.address} chain={node.chain} label={node.label} digits={node.digits} />
    </div>
  );
}

function Leg({ usd, text }: { usd: number; text: string }) {
  return (
    <div className="mf-leg">
      <b>{dollars(usd)}</b>
      <i aria-hidden="true" />
      <span>{text}</span>
    </div>
  );
}

/** Where the money went, left to right: in from one account, round the group through the contract that paid it, out to one address. */
export function MoneyFlow({ file, as: Heading = 'h2' }: { file: ThreadCase; as?: 'h2' | 'h3' }) {
  const { flow, linked } = file;
  return (
    <figure className="ev mf" id="money-flow">
      <figcaption className="ev-head">
        <Heading className="ev-verdict press-display">{flow.verdict}</Heading>
      </figcaption>
      <div className="mf-row">
        <End node={flow.from} />
        <Leg usd={flow.inUsd} text={flow.inText} />
        <div className="mf-round">
          <svg viewBox="0 0 300 300" aria-hidden="true">
            <circle className="mf-track" cx="150" cy="150" r="128" />
            <path className="mf-crowd" d={ringOfWallets(linked.wallets, 128, 150, 22)} />
            {['mf-turn-gap', 'mf-turn'].map((c) => (
              <path key={c} className={c} d="M145 11l12 11-12 11M155 267l-12 11 12 11" />
            ))}
          </svg>
          <div className="mf-sum">
            <b>{dollars(flow.roundUsd)}</b>
            <span>{flow.roundText}</span>
          </div>
        </div>
        <Leg usd={flow.outUsd} text={flow.outText} />
        <End node={flow.to} />
      </div>
      <div className="mf-under">
        <p>
          Every job went through the <WalletChip value={flow.contract.address} chain={flow.contract.chain} label={flow.contract.label} />, which
          paid {dollars(flow.backUsd)} back to the same {linked.wallets} wallets.
        </p>
        <p>
          <b>{dollars(flow.feesUsd)}</b> {flow.feesText}. {flow.rest}
        </p>
      </div>
    </figure>
  );
}
