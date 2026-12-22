import Link from 'next/link';
import { PressShell, Masthead, PressDateline, Colophon } from '@/components/press';

export const metadata = {
  title: 'ChainWard Attest: flagged reports, written onto Base',
  description:
    'ChainWard writes flagged reports onto Base as EAS attestations (signed public records), so any agent or contract can check what we found about an address before it pays, and verify it. On-chain behavior only; no flags is not a clearance. Open source.',
  alternates: { canonical: 'https://chainward.ai/attest' },
  openGraph: {
    title: 'ChainWard Attest: flagged reports, written onto Base',
    description:
      'Flagged ChainWard reports as EAS attestations on Base. Check an address before you pay it.',
    images: [{ url: '/chainward-og-card.png', width: 1200, height: 630 }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'ChainWard Attest: flagged reports, written onto Base',
    description: 'Flagged ChainWard reports as EAS attestations on Base. Check an address before you pay it.',
    images: ['/chainward-og-card.png'],
  },
};

const SCHEMA_UID = '0x09573690adba41164227b57600aa02061b0ce79dc0655e4c8b36bfe95bb41552';
const ATTESTER = '0x5edc6276B89CC185aC8D6A7eCfdE076e1ACf50DF';

const FIELDS = [
  { name: 'band', desc: 'How much surfaced and how serious: low-signal, mixed, elevated or high-signal. The check answers Hold on elevated, high-signal, or any high-severity flag.' },
  { name: 'flagIds', desc: 'Stable ids of every flag raised (dormant_wallet, stranded_value, …).' },
  { name: 'high / medium / low / infoCount', desc: 'Flags by severity, so a contract can branch without parsing strings.' },
  { name: 'asOfBlock', desc: 'The Base block the report was read at.' },
  { name: 'reportURI', desc: 'The human-readable report on chainward.ai.' },
  { name: 'reportHash', desc: 'A keccak256 fingerprint of the canonical report JSON (evidence and the not-assessed list included), so anyone can confirm the report was not changed.' },
  { name: 'scope', desc: 'The limit, written into every attestation: on-chain behavior only, and no flags is not a clearance.' },
];

const READ_PATHS = [
  {
    name: 'API',
    body: 'GET api.chainward.ai/api/risk/attestation/<address> returns the uid, tx, explorer link, and the exact canonical JSON to recompute the hash.',
  },
  {
    name: 'EAS',
    body: 'base.easscan.org or its GraphQL: filter by the schema UID, the recipient, and ChainWard’s attester.',
  },
  {
    name: 'MCP',
    body: 'check_counterparty in chainward-mcp-server (npx -y chainward-mcp-server), for AI assistants and agents that call tools over MCP.',
  },
  {
    name: 'Example agent',
    body: 'examples/check-counterparty.ts finds the attestation, re-reads it from the EAS contract, verifies the hash, and applies a payment policy. examples/x402-guard does the same inside an x402 client (x402 lets one program pay another a few cents per request in USDC) and refuses to pay a flagged seller before signing.',
  },
];

/** Live count from the EAS indexer, so the page never claims more than the chain shows. */
async function attestationCount(): Promise<number | null> {
  try {
    const res = await fetch('https://base.easscan.org/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        query: `query ($s: String!, $a: String!) {
          aggregateAttestation(where: { schemaId: { equals: $s }, attester: { equals: $a }, revoked: { equals: false } }) {
            _count { _all }
          }
        }`,
        variables: { s: SCHEMA_UID, a: ATTESTER },
      }),
      next: { revalidate: 300 },
    });
    const json = (await res.json()) as { data?: { aggregateAttestation?: { _count?: { _all?: number } } } };
    return json.data?.aggregateAttestation?._count?._all ?? null;
  } catch {
    return null;
  }
}

export default async function AttestPage() {
  const count = await attestationCount();
  const live = count !== null && count > 0;

  return (
    <PressShell>
      <PressDateline />
      <div className="press-wrap">
        <Masthead />

        <section className="att-hero">
          <div className="press-fileno">
            ChainWard Attest <span className="ph-dateline-sep">·</span> EAS on Base
          </div>
          <h1 className="att-title press-display">
            Check a counterparty <em>before</em> you pay it.
          </h1>
          <p className="att-lede">
            More people are paying AI agents, and agents are paying each other, in USDC
            on Base. ChainWard&apos;s free check reads an address&apos;s on-chain history
            and answers Pay or Hold, with one reason. ChainWard Attest writes flagged
            reports onto Base itself as <strong>EAS attestations</strong> (signed, public
            records anyone can read), so any agent, contract or app can see what we found
            about an address, and verify it, without trusting our website.
          </p>
          <div className="att-meta">
            {live && <span>{count.toLocaleString()} attestations on Base</span>}
            <span>open source · MIT</span>
            <span>free to read</span>
            <span>on-chain behavior only</span>
          </div>
        </section>

        <hr className="press-rule" />

        <section className="att-section">
          <span className="press-label">What goes on-chain</span>
          <h2 className="att-h2 press-display">One attestation per flagged report. The limit travels with it.</h2>
          <p className="att-p">
            The recipient is the address that was checked. Each new report points
            back to the previous one, so the history is on-chain too.
          </p>
          <dl className="att-fields">
            {FIELDS.map((f) => (
              <div key={f.name} className="att-field">
                <dt className="att-field-name mono">{f.name}</dt>
                <dd className="att-field-desc">{f.desc}</dd>
              </div>
            ))}
          </dl>
        </section>

        <hr className="press-rule" />

        <section className="att-section">
          <span className="press-label">Trust</span>
          <h2 className="att-h2 press-display">
            The schema is public. <em>Check the attester.</em>
          </h2>
          <p className="att-p">
            Anyone can attest with a public EAS schema. Only attestations signed by
            ChainWard&apos;s attester are ChainWard&apos;s.
          </p>
          <div className="att-ids">
            <div>
              <span className="att-id-label">Attester</span>
              <a
                className="mono att-id"
                href={`https://basescan.org/address/${ATTESTER}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {ATTESTER}
              </a>
            </div>
            <div>
              <span className="att-id-label">Schema UID</span>
              <a
                className="mono att-id"
                href={`https://base.easscan.org/schema/view/${SCHEMA_UID}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {SCHEMA_UID}
              </a>
            </div>
            <div>
              <span className="att-id-label">EAS contract</span>
              <span className="mono att-id">0x4200000000000000000000000000000000000021</span>
            </div>
          </div>
        </section>

        <hr className="press-rule" />

        <section className="att-section">
          <span className="press-label">Reading it</span>
          <h2 className="att-h2 press-display">Four ways in.</h2>
          <dl className="att-fields">
            {READ_PATHS.map((r) => (
              <div key={r.name} className="att-field">
                <dt className="att-field-name mono">{r.name}</dt>
                <dd className="att-field-desc">{r.body}</dd>
              </div>
            ))}
          </dl>
          <p className="att-p">
            The example agent reads ChainWard&apos;s latest attestation for an address,
            checks the fingerprint, and applies a sample policy you can change: a
            high-severity flag means hold the payment.
          </p>
          <pre className="att-code mono">
            <code>{`$ git clone https://github.com/saltxd/chainward && cd chainward && pnpm install
$ npx tsx examples/check-counterparty.ts 0x…

ChainWard on 0x… (as of block 51,799,275, 2 days ago):
  band high-signal · flags dormant_wallet, stranded_value · high 1 / medium 1 / low 0 / info 0
  report https://chainward.ai/report/0x… · hash verified
Policy: high-severity flag on record → hold the payment for review.`}</code>
          </pre>
          <p className="att-p">
            Full schema, verification steps, and what does and doesn&apos;t get attested:{' '}
            <a
              className="press-link"
              href="https://github.com/saltxd/chainward/blob/main/docs/ATTEST.md"
              target="_blank"
              rel="noopener noreferrer"
            >
              docs/ATTEST.md
            </a>
            .
          </p>
        </section>

        <hr className="press-rule" />

        <section className="att-section">
          <span className="press-label">Pay per check</span>
          <h2 className="att-h2 press-display">
            Need it fresh? <em>Pay per call.</em>
          </h2>
          <p className="att-p">
            <span className="mono">GET api.chainward.ai/api/risk/x402?address=0x…</span> returns Pay
            or Hold with its reason and the full report, no older than 24 hours, running a new check
            when needed. It costs 0.05 USDC on Base per call, paid over x402, with no account and no API
            key. You are charged only after the check succeeds, so a failed check costs nothing.
          </p>
          <p className="att-p">
            Paying an x402 seller?{' '}
            <span className="mono">GET api.chainward.ai/api/risk/seller-demand?address=0x…</span> (0.10
            USDC) shows where its buyers get their USDC: how much traces back to the seller (including
            payers who go through payment proxies such as Meridian and Fluxa), how much it pays back, and
            whether one wallet funds most buyers. It is the method behind{' '}
            <a className="press-link" href="/decodes/x402-on-base">
              the x402-on-Base decode
            </a>
            , and it runs weekly on Base’s largest sellers on{' '}
            <a className="press-link" href="/x402">
              the x402 seller board
            </a>
            .
          </p>
          <p className="att-p">
            Building for BNB Chain’s Set and Earn?{' '}
            <span className="mono">GET api.chainward.ai/api/risk/hires?agent=&lt;id&gt;&amp;chain=bsc</span>{' '}
            (0.10 USDC) shows whether an agent’s hirers are wallets its owner neither is nor funded. It runs
            daily on every agent hired since Oct 1, on{' '}
            <a className="press-link" href="/set-and-earn">
              the Set and Earn board
            </a>
            .
          </p>
          <pre className="att-code mono">
            <code>{`$ cd chainward/examples/pay-per-check && npm install
$ BUYER_PRIVATE_KEY=0x… npx tsx index.ts 0x…`}</code>
          </pre>
        </section>

        <hr className="press-rule" />

        <section className="att-section">
          <span className="press-label">Start here</span>
          <h2 className="att-h2 press-display">Flagged reports go on-chain. Most checks don&apos;t.</h2>
          <p className="att-p">
            Run the free check on any Base address. Its report is attested on Base, usually within
            about 10 minutes, only when all of this holds: it was filed in the last 7 days from an
            up-to-date copy of the chain, it carries at least one flag based on what the address
            actually did (missing activity or a sanctions-list match alone doesn&apos;t count), and the
            address isn&apos;t one of ChainWard&apos;s own. At most 50 reports go on-chain a day. BNB
            Chain reports are not attested.
          </p>
          <Link href="/#check" className="press-btn att-cta">
            Run a free risk check →
          </Link>
        </section>

        <Colophon />
      </div>

      <style>{`
        .att-hero { padding: 44px 0 40px; }
        .att-title {
          margin: 16px 0 0;
          font-size: clamp(36px, 5.6vw, 66px);
          line-height: 1.08;
          letter-spacing: -0.01em;
          max-width: 900px;
        }
        .att-title em, .att-h2 em {
          font-style: italic;
          color: var(--oxblood);
        }
        .att-lede {
          margin: 22px 0 0;
          font-family: var(--font-text);
          font-size: 19px;
          line-height: 1.55;
          color: var(--ink-soft);
          max-width: 660px;
        }
        .att-lede strong { color: var(--ink); font-weight: 640; }
        .att-meta {
          margin-top: 20px;
          display: flex;
          gap: 10px 22px;
          flex-wrap: wrap;
          font-family: var(--font-mono), ui-monospace, monospace;
          font-size: 11px;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: var(--ink-faint);
        }
        .att-meta span::before { content: '§ '; color: var(--oxblood); }

        .att-section { padding: 44px 0; }
        .att-h2 {
          margin: 14px 0 0;
          font-size: clamp(26px, 3.6vw, 40px);
          line-height: 1.05;
          max-width: 820px;
        }
        .att-p {
          margin: 20px 0 0;
          font-family: var(--font-text);
          font-size: 17px;
          line-height: 1.6;
          color: var(--ink-soft);
          max-width: 660px;
        }

        .att-fields { margin: 28px 0 0; padding: 0; border-top: 3px double var(--rule-strong); }
        .att-field {
          display: grid;
          grid-template-columns: 260px 1fr;
          gap: 24px;
          padding: 14px 0;
          border-bottom: 1px solid var(--rule);
          align-items: baseline;
        }
        .att-field-name { font-size: 13px; color: var(--oxblood); }
        .att-field-desc {
          margin: 0;
          font-family: var(--font-text);
          font-size: 16px;
          line-height: 1.5;
          color: var(--ink-soft);
        }
        @media (max-width: 640px) {
          .att-field { grid-template-columns: 1fr; gap: 4px; }
        }

        .att-ids { margin-top: 24px; display: grid; gap: 12px; max-width: 760px; }
        .att-id-label {
          display: block;
          font-family: var(--font-mono), ui-monospace, monospace;
          font-size: 10px;
          letter-spacing: 0.14em;
          text-transform: uppercase;
          color: var(--ink-faint);
        }
        .att-id { font-size: 13px; color: var(--ink); overflow-wrap: anywhere; text-decoration: none; }
        a.att-id:hover { color: var(--oxblood); }

        .att-code {
          margin: 28px 0 0;
          background: var(--paper-2);
          border: 1px solid var(--rule-strong);
          padding: 18px 22px;
          font-size: 12.5px;
          line-height: 1.6;
          color: var(--ink);
          max-width: 720px;
          overflow-x: auto;
        }
        .att-cta { margin-top: 24px; }
      `}</style>
    </PressShell>
  );
}
