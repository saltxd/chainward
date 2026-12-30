import type { AgentCase, Payment } from '@/cases/types';
import { count, dollars } from '@/lib/money';
import { TxLink } from './TxLink';
import { WalletChip } from './WalletChip';
import './evidence.css';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const clock = (iso: string) => iso.slice(11, 19);

/** The proof at arm's length: the same prize in and out of each agent, and everything it paid the owner. */
export function AgentProof({ file }: { file: AgentCase }) {
  const { proof, agents, linked } = file;
  const link = (p: Payment) => (
    <TxLink hash={p.tx} chain={linked.chain}>
      {dollars(p.usd)}
    </TxLink>
  );
  return (
    <figure className="ev ap" id="agent-by-agent">
      <figcaption className="ev-head">
        <h2 className="ev-verdict ev-verdict--small press-display">{proof.verdict}</h2>
        <p className="ev-text">{proof.text}</p>
      </figcaption>
      <ol className="ap-rows">
        {agents.map((a) => (
          <li key={a.address}>
            <div className="ap-who">
              <b>{a.name}</b>
              <WalletChip value={a.address} chain={linked.chain} />
            </div>
            <dl>
              <div>
                <dt>Got its prize</dt>
                <dd>
                  {link(a.lastPrize)} at <span className="mono">{clock(a.lastPrize.at)}</span>
                </dd>
              </div>
              <div className="ap-out">
                <dt>Paid the owner</dt>
                <dd>
                  {link(a.passedOn)} at <span className="mono">{clock(a.passedOn.at)}</span>
                </dd>
              </div>
              <div>
                <dt>To the owner in all</dt>
                <dd>
                  {dollars(a.to[0]!)} in {count(a.sweeps.count)} payments, the largest {link(a.sweeps.largest)}
                </dd>
              </div>
              <div>
                <dt>Its token was launched</dt>
                <dd>
                  <TxLink hash={a.launch.tx} chain={linked.chain}>
                    {day(a.launch.at)}
                  </TxLink>{' '}
                  at <span className="mono">{clock(a.launch.at)}</span>
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ol>
      <p className="ev-text tw-more">{proof.note}</p>
    </figure>
  );
}
