import Link from 'next/link';
import type { ReactNode } from 'react';
import { termix } from '@/cases/termix-on-chain';
import type { NamedAddress } from '@/cases/types';
import { OPERATOR_TEXT, confidenceOf } from '@/cases/confidence';
import { Drawing } from '@/components/evidence/LinkedWallets';
import { LookCloser } from '@/components/evidence/LookCloser';
import { spotsOf } from '@/components/evidence/spots';
import { explorerUrl } from '@/lib/explorer';
import { count, dollars, wholeDollars } from '@/lib/money';
import { Rise } from './rise';

const Address = ({ of }: { of: NamedAddress }) => (
  <a href={explorerUrl('address', of.address, of.chain)} target="_blank" rel="noopener noreferrer">
    {of.label.toLowerCase()}
  </a>
);

/** One group of the case, drawn payment by payment: the drawing of the published investigation, as large as the page. */
export function Group() {
  const { linked, flow, caveat } = termix;
  const told = `The three steps below as one drawing: one account at the start, ${linked.who} in threads, one address at the end.`;
  /** What moved in each step. The second one is how the $10,000 became so much business. */
  const moved: ReactNode[] = [
    <>
      {wholeDollars(flow.inUsd)} from a <Address of={flow.from} />.
    </>,
    <>
      Two by two they hired only each other: {count(linked.jobs)} jobs, {wholeDollars(linked.flaggedUsd)}.
    </>,
    <>
      {dollars(flow.outUsd)} into a <Address of={flow.to} />.
    </>,
  ];
  return (
    <section id="group" className="sec" aria-labelledby="group-title">
      <Rise id="group-title">{linked.verdict}</Rise>
      <p className="group-who rv">
        {linked.who}, {OPERATOR_TEXT[confidenceOf(linked.ties)]}. {wholeDollars(linked.flaggedUsd)} flagged.
      </p>
      <div className="group">
        <div className="group-fig ev">
          <LookCloser finding={termix.slug} verdict={linked.verdict} {...spotsOf(termix)}>
            <Drawing file={termix} shape="wide" label={told} />
            <Drawing file={termix} shape="tall" label={told} />
          </LookCloser>
        </div>
        <ol className="group-steps rv">
          {linked.steps.map((s, i) => (
            <li key={s.title}>
              <span>{s.when}</span>
              <b>{s.title}</b>
              <p>{moved[i]}</p>
            </li>
          ))}
        </ol>
      </div>
      <div className="group-foot rv">
        <p>
          Every dot is a wallet and every red line is a payment, read from Base. The red dots are the{' '}
          {linked.ties.sameCashOut} that emptied into one address.{' '}
          <Link href="/decodes/termix-on-chain#linked-wallets">Open the investigation</Link>
        </p>
        <p>
          <b>What weakens it:</b> {caveat}
        </p>
      </div>
    </section>
  );
}
