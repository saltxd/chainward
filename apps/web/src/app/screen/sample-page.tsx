import Link from 'next/link';
import { SAMPLE_SPLIT as SPLIT } from './sample';
import { SamplePdfLink } from './sample-pdf-link';
import './sample-page.css';

// The page a program gets back, filled in with a list anyone can check: every figure
// below is in the published TermiX decode (deliverables/termix-on-chain/decode.md).

const TERMIX = '/decodes/termix-on-chain';

interface Proof {
  label: string;
  href: string;
}

const GROUPS: { wallets: string; tie: string; detail: string; proof: Proof[] }[] = [
  {
    wallets: '3,726',
    tie: 'One account, trees of five',
    detail:
      'One account funded 720 wallets, most of them in five bursts. 680 of those each paid exactly four new wallets.',
    proof: [{ label: 'The five bursts, in the investigation', href: TERMIX }],
  },
  {
    wallets: '79',
    tie: 'One pocket',
    detail: 'Sent $2,988.90 to one address inside 98 seconds on Sep 22. For most of them it was the last they had.',
    proof: [
      { label: 'One of the 79', href: 'https://base.blockscout.com/tx/0x4b85caedde5c964fcbc69dcd15498687156670efd33a19f7357d673486330bcc' },
    ],
  },
  {
    wallets: '3',
    tie: 'A loop',
    detail: 'A paid B, B paid C, C paid A, all inside 70 minutes. $28.68 went out and $26.94 came back.',
    proof: [
      { label: 'A to B', href: 'https://base.blockscout.com/tx/0x9a60d9d2848df94553c15fc887610bdfb6b618223d975b868323ae2efe1745a0' },
      { label: 'B to C', href: 'https://base.blockscout.com/tx/0xe6e20a7e009f3c62e58063b6603e8510141e29815b4d4e0bb16497f541fde724' },
      { label: 'C to A', href: 'https://base.blockscout.com/tx/0x411fd453700e925e4a919565fb34d0c21e2b48bddea7640dba756d698c4f6868' },
    ],
  },
];

function ProofLink({ label, href }: Proof) {
  return href.startsWith('/') ? (
    <Link href={href}>{label}</Link>
  ) : (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {label}
    </a>
  );
}

export function SamplePage() {
  return (
    <section id="sample" className="sample" aria-labelledby="sample-title">
      <h2 id="sample-title" className="press-display">
        A page like this comes back
      </h2>
      <p className="sample-lead">
        This one is about 19,900 wallets on TermiX, a marketplace where AI agents hire other agents and each job earns
        points. Anyone can check it in our <Link href={TERMIX}>published investigation</Link>. Yours goes only to you.
      </p>

      <div className="paper">
        <header>
          <p>TermiX points program</p>
          <p>Base and BNB Chain, July 3 to September 29, 2026</p>
        </header>

        <p className="paper-answer press-display">
          <strong>18,862</strong> of 19,900 wallets were paying each other.
        </p>
        <p className="paper-note">
          They bought jobs from each other. The table shows what else links them. 99.11% of the fees came from them. 488
          wallets looked like ordinary users.
        </p>

        <h3>The whole list</h3>
        <table className="paper-split">
          <thead>
            <tr>
              <th scope="col">Wallets</th>
              <th scope="col">What we found</th>
              <th scope="col">Share of fees</th>
            </tr>
          </thead>
          <tbody>
            {SPLIT.map((r) => (
              <tr key={r.wallets} className={`is-${r.tone}`}>
                <td>{r.wallets}</td>
                <td>{r.found}</td>
                <td>{r.share}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h3>Look at these first</h3>
        <ul className="paper-groups">
          {GROUPS.map((g) => (
            <li key={g.tie}>
              <span className="paper-count">{g.wallets}</span>
              <div>
                <b>{g.tie}</b>
                <p>{g.detail}</p>
                <p className="paper-proof">
                  {g.proof.map((p) => (
                    <ProofLink key={p.href} {...p} />
                  ))}
                </p>
              </div>
            </li>
          ))}
        </ul>

        <div className="paper-close">
          <div>
            <h3>What we can&apos;t tell you</h3>
            <p>
              Who is behind a wallet. On BNB Chain most of the money came through an exchange, which hides who
              withdrew it. That is why links by timing are marked apart from links by transfer.
            </p>
          </div>
          <div>
            <h3>What you could do next</h3>
            <p>
              Hold the wallets linked by a transfer and check them when they claim. Look through the ones linked by
              timing before you decide. Pay the rest.
            </p>
          </div>
        </div>
      </div>
      <p className="sample-after">
        A page like this is free the first time. The full check adds a file with every wallet, its group, and the
        transactions behind each link.
      </p>
      <p className="sample-after">
        Someone else decides? <SamplePdfLink />
      </p>
    </section>
  );
}
