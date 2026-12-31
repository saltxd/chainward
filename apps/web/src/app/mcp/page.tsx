import Link from 'next/link';
import { PressShell, Masthead, Colophon, CodeBlock } from '@/components/press';
import { NotFor } from '@/components/NotFor';

const SERVER = 'https://api.chainward.ai/mcp';
// Claude's own link for this: its "Add custom connector" window with our name and address filled in
// (claude.com/docs/connectors/building/directory-vs-custom). In a team only an owner can add one.
const FILLED_IN = `modal=add-custom-connector&connectorName=ChainWard&connectorUrl=${encodeURIComponent(SERVER)}`;
const ADD_TO_CLAUDE = `https://claude.ai/customize/connectors?${FILLED_IN}`;
const ADD_FOR_A_TEAM = `https://claude.ai/admin-settings/connectors?${FILLED_IN}`;

export const metadata = {
  title: 'ChainWard MCP: check an address before your AI assistant pays it',
  description:
    'Add ChainWard to any MCP-compatible AI assistant (Claude Desktop, Cursor, Claude Code, Codex). Before it pays an address on Base or BNB Chain, it can ask: Pay or Hold, and why. Plus lookups on known AI agents.',
  alternates: { canonical: 'https://chainward.ai/mcp' },
  openGraph: {
    title: 'ChainWard MCP: check an address before your AI assistant pays it',
    description:
      'Add https://api.chainward.ai/mcp: before paying an address, your assistant gets Pay or Hold and the reason. Plus a rug check, known-agent lookups and ChainWard’s decodes.',
    images: [{ url: '/chainward-og-card.png', width: 1200, height: 630 }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'ChainWard MCP: check an address before your AI assistant pays it',
    description: 'Add https://api.chainward.ai/mcp: before paying an address, your assistant gets Pay or Hold and the reason. Plus a rug check, known-agent lookups and ChainWard’s decodes.',
    images: ['/chainward-og-card.png'],
  },
};

const TOOLS = [
  { name: 'check_counterparty', desc: "Before paying 0x…: Pay or Hold with the one reason, the flags behind it, and the EAS attestation on Base when ChainWard has published one. When there is too little to judge it says Inactive, No track record, Couldn't check or Payer hidden. A report over a day old is checked again first. chain: 'bsc' checks a BNB Chain address. On-chain behavior only; Pay isn't a guarantee." },
  { name: 'check_payout_list', desc: "Before paying a list of wallets (rewards, an airdrop, contest winners): a quick look at which of them look linked, with the transactions to check. 2 to 100 wallets on Base or BNB Chain, five lists a day, free. People who use it on claude.ai share those five. It reads only who sent each wallet its first money, so no link found isn't an all-clear." },
  { name: 'lookup_agent', desc: 'Is 0x… a known AI agent? Returns its label, framework, its ACP profile (its listing on Virtuals’ agent marketplace) and related decodes. Fast.' },
  { name: 'get_agent_profile', desc: '24h/7d stats, hourly balance history, daily gas, 20 most recent transactions, matching decodes.' },
  { name: 'get_agent_economics', desc: 'Lifetime ACP revenue, aGDP (Virtuals’ total of the value that passed through an agent’s jobs, trading volume included), jobs and success rate; 30-day on-chain revenue, gas, profit and loss, and gas efficiency.' },
  { name: 'get_observatory_overview', desc: 'Ecosystem-wide stats: agents tracked, gas burned, portfolio value, recent volume.' },
  { name: 'get_top_agents', desc: 'Leaderboard by activity. Who is doing what on Base, ranked.' },
  { name: 'get_activity_feed', desc: 'Live feed of labeled-agent transactions across the ecosystem.' },
  { name: 'list_decodes', desc: 'Every published ChainWard Decode, newest first. Each with its target addresses.' },
  { name: 'rug_check', desc: "Before buying a Base token: Hold, Review or No flags with the one reason, plus who launched it and whether that wallet sent out its launch tokens. Free up to 20 fresh checks an hour; $0.02 a call over x402 for volume. Hold when the launch wallet pulled the liquidity it added. No honeypot or sell simulation." },
  { name: 'find_decodes_for_address', desc: 'Has ChainWard written about 0x…? Returns matching Decode URLs.' },
];

const SURFACES = [
  { surface: 'Claude Code', transport: 'hosted URL or stdio', status: 'live' },
  { surface: 'Claude, as a custom connector', transport: 'hosted URL', status: 'live' },
  { surface: 'Claude Desktop', transport: 'stdio', status: 'live' },
  { surface: 'Cursor', transport: 'hosted URL or stdio', status: 'live' },
  { surface: 'Codex', transport: 'stdio', status: 'live' },
  { surface: 'Your own client', transport: 'hosted URL or stdio', status: 'live' },
];

export default function McpPage() {
  return (
    <PressShell>
      <div className="press-wrap">
        <Masthead />

        {/* Hero */}
        <section className="page-head">
          <h1 className="page-title press-display">
            Your AI assistant can now ask who&apos;s on the other side.
          </h1>
          <p className="page-lede">
            Before it pays an address, it asks ChainWard: Pay or Hold, and why. Give it
            a list of wallets, and it tells you which ones look linked.
          </p>
          <div className="mcp-add">
            <a href={ADD_TO_CLAUDE} target="_blank" rel="noopener noreferrer" className="press-btn">
              Add to Claude
            </a>
            <a href={ADD_FOR_A_TEAM} target="_blank" rel="noopener noreferrer" className="press-btn press-btn--ghost">
              Add for a Claude team
            </a>
          </div>
          <p className="mcp-note">
            Free, and no account with us. Claude opens with our name and address filled in,
            and you confirm. In a team or company, an owner adds it once for everybody.
          </p>
          <p className="mcp-note">Another assistant? Give it this address:</p>
          <div className="mcp-address">
            <CodeBlock>{SERVER}</CodeBlock>
          </div>
        </section>

        <hr className="press-rule" />

        <section className="mcp-section">
          <h2 className="mcp-h2 press-display">Or set it up in a terminal.</h2>
          <p className="mcp-p">
            <strong>chainward-mcp-server</strong> puts ChainWard&apos;s check inside
            your AI assistant. MCP (Model Context Protocol) is how assistants such as
            Claude Desktop, Cursor, Claude Code and Codex call outside tools. Install
            it once and your assistant can check an address on Base or BNB Chain
            before paying it, look up known AI agent wallets, and search our decodes,
            before you sign a single transaction.
          </p>
          <pre className="mcp-install mono">
            <code>{`# hosted, nothing to install
$ claude mcp add --transport http chainward https://api.chainward.ai/mcp

# or run it yourself
$ npx -y chainward-mcp-server`}</code>
          </pre>
          <div className="mcp-meta">
            <span>never signs or pays</span>
            <span>no api key required</span>
            <span>npm: chainward-mcp-server</span>
          </div>
        </section>

        <hr className="press-rule" />

        {/* What it does */}
        <section className="mcp-section">
          <h2 className="mcp-h2 press-display">
            Your assistant asks before it pays.
          </h2>
          <p className="mcp-p">
            When your assistant is about to pay an address, it calls{' '}
            <code className="mcp-inline mono">check_counterparty</code> and gets one
            answer: Pay or Hold, with the reason behind it. When there isn&apos;t
            enough to judge, it says so (Inactive, No track record, Couldn&apos;t
            check or Payer hidden) instead of guessing. The check reads on-chain
            behavior only, so Pay means nothing turned up against paying, not a
            guarantee.
          </p>
          <p className="mcp-p">
            Paying a whole list? <code className="mcp-inline mono">check_payout_list</code>{' '}
            takes a quick look at which of the wallets look linked. Our own check of a
            list goes further, and the first check is free:{' '}
            <Link href="/#ask">ask us</Link>.
          </p>
          <p className="mcp-p">
            The other tools answer the questions around a payment: is this address a
            known AI agent, what has it been doing lately, and has ChainWard written
            about it?
          </p>
        </section>

        <hr className="press-rule" />

        {/* The tools */}
        <section className="mcp-section">
          <h2 className="mcp-h2 press-display">{TOOLS.length} tools. None can move money.</h2>
          <p className="mcp-p">
            Your assistant picks the right tool from the description. A fresh
            address check is free up to 8 an hour, and its report is public on
            chainward.ai, like one run on the site. A payout list is never
            published, and our server deletes it within a day (
            <Link href="/privacy">privacy</Link>).
          </p>
          <dl className="mcp-tools">
            {TOOLS.map((t) => (
              <div key={t.name} className="mcp-tool">
                <dt className="mcp-tool-name mono">{t.name}</dt>
                <dd className="mcp-tool-desc">{t.desc}</dd>
              </div>
            ))}
          </dl>
        </section>

        <hr className="press-rule" />

        <section className="mcp-section">
          <h2 className="mcp-h2 press-display">What it is not for.</h2>
          <NotFor className="mcp-p" />
        </section>

        <hr className="press-rule" />

        {/* Composition */}
        <section className="mcp-section">
          <h2 className="mcp-h2 press-display">
            Pair it with Base MCP. Read before you write.
          </h2>
          <p className="mcp-p">
            ChainWard reads. Base MCP writes. Your assistant sees both and uses
            them together: check the address with ChainWard, then build the
            unsigned payment with Base MCP. You sign in your own Base Account.
            ChainWard never sees the key.
          </p>
          <pre className="mcp-config mono">
            <code>{`// claude_desktop_config.json or .cursor/mcp.json
{
  "mcpServers": {
    "chainward": {
      "command": "npx",
      "args": ["-y", "chainward-mcp-server"]
    }
  }
}

// a client that connects by URL (Cursor, for one)
{
  "mcpServers": {
    "chainward": { "url": "https://api.chainward.ai/mcp" }
  }
}`}</code>
          </pre>
          <p className="mcp-p">
            Base MCP is not an npm package: it is a hosted server at{' '}
            <code className="mcp-inline mono">mcp.base.org</code>. Add it to your
            client as a remote MCP server next to ChainWard.
          </p>
        </section>

        <hr className="press-rule" />

        {/* Install */}
        <section className="mcp-section">
          <h2 className="mcp-h2 press-display">
            Works in every MCP-capable surface today. No partnership required.
          </h2>
          <div className="mcp-table">
            <div className="mcp-row mcp-row-head">
              <span>Surface</span>
              <span>Transport</span>
              <span>Status</span>
            </div>
            {SURFACES.map((s) => (
              <div key={s.surface} className="mcp-row">
                <span>{s.surface}</span>
                <span className="mono">{s.transport}</span>
                <span className="mcp-ok">{s.status}</span>
              </div>
            ))}
          </div>
          <p className="mcp-p" style={{ marginTop: 24 }}>
            Nothing to install: any MCP client that connects by URL can use the hosted
            server at <code className="mcp-inline mono">https://api.chainward.ai/mcp</code>{' '}
            (Streamable HTTP, no API key). To run your own over HTTP:{' '}
            <code className="mcp-inline mono">
              CHAINWARD_MCP_TRANSPORT=http PORT=3300 npx -y chainward-mcp-server
            </code>
            .
          </p>
        </section>

        {/* Closing */}
        <section className="mcp-close">
          <h2 className="mcp-close-title press-display">
            Check before every payment.
          </h2>
          <p className="mcp-close-sub">
            ChainWard is that check. Install it next to whatever signs.
          </p>
          <div className="mcp-close-ctas">
            <a
              href="https://www.npmjs.com/package/chainward-mcp-server"
              target="_blank"
              rel="noopener noreferrer"
              className="press-btn"
            >
              npm: chainward-mcp-server →
            </a>
            <Link href="/decodes" className="press-btn press-btn--ghost">
              Read our findings
            </Link>
          </div>
        </section>

        <Colophon />
      </div>

      <style>{`
        .mcp-install {
          margin: 28px 0 0;
          background: var(--paper-2);
          border: 1px solid var(--rule-strong);
          padding: 18px 22px;
          font-size: 14px;
          color: var(--ink);
          max-width: 620px;
          overflow-x: auto;
        }
        .mcp-add {
          margin-top: 28px;
          display: flex;
          flex-wrap: wrap;
          gap: 12px;
        }
        .mcp-note {
          margin: 18px 0 0;
          max-width: 620px;
          font-family: var(--font-text);
          font-size: 17px;
          line-height: 1.55;
          color: var(--ink-soft);
        }
        .mcp-address { max-width: 620px; }
        .mcp-meta {
          margin-top: 18px;
          display: flex;
          gap: 10px 22px;
          flex-wrap: wrap;
          font-family: var(--font-text);
          font-size: 15px;
          color: var(--ink-faint);
        }
        .mcp-meta span::before { content: ''; color: var(--oxblood); }

        .mcp-section { padding: 44px 0; }
        .mcp-h2 {
          margin: 14px 0 0;
          font-size: clamp(26px, 3.6vw, 40px);
          line-height: 1.05;
          max-width: 820px;
        }
        .mcp-h2 em {
          font-style: italic;
          color: var(--oxblood);
        }
        .mcp-p {
          margin: 20px 0 0;
          font-family: var(--font-text);
          font-size: 17px;
          line-height: 1.6;
          color: var(--ink-soft);
          max-width: 660px;
        }
        .mcp-p em { font-style: italic; color: var(--ink); }
        .mcp-p a {
          color: var(--ink);
          text-decoration: underline;
          text-decoration-color: var(--thread);
          text-decoration-thickness: 1px;
          text-underline-offset: 4px;
        }

        .mcp-tools {
          margin: 28px 0 0;
          padding: 0;
          border-top: 1px solid var(--rule-strong);
        }
        .mcp-tool {
          display: grid;
          grid-template-columns: 260px 1fr;
          gap: 24px;
          padding: 14px 0;
          border-bottom: 1px solid var(--rule);
          align-items: baseline;
        }
        .mcp-tool-name { font-size: 15px; color: var(--ink); }
        .mcp-tool-desc {
          margin: 0;
          font-family: var(--font-text);
          font-size: 16px;
          line-height: 1.5;
          color: var(--ink-soft);
        }
        @media (max-width: 640px) {
          .mcp-tool { grid-template-columns: 1fr; gap: 4px; }
        }

        .mcp-config {
          margin: 28px 0 0;
          background: var(--paper-2);
          border: 1px solid var(--rule-strong);
          padding: 18px 22px;
          font-size: 13px;
          line-height: 1.6;
          color: var(--ink);
          max-width: 620px;
          overflow-x: auto;
        }
        .mcp-inline {
          color: var(--ink);
          background: var(--oxblood-wash);
          border: 1px solid var(--rule);
          padding: 1px 6px;
          font-size: 0.82em;
          overflow-wrap: anywhere;
        }

        .mcp-table {
          margin-top: 28px;
          border-top: 1px solid var(--rule-strong);
          border-bottom: 1px solid var(--rule-strong);
          max-width: 720px;
        }
        .mcp-row {
          display: grid;
          grid-template-columns: 1.6fr 1.4fr 0.8fr;
          gap: 16px;
          padding: 12px 4px;
          border-bottom: 1px solid var(--rule);
          font-family: var(--font-text);
          font-size: 15px;
          color: var(--ink-soft);
        }
        .mcp-row:last-child { border-bottom: none; }
        .mcp-row .mono { font-size: 13px; }
        .mcp-row-head {
          font-family: var(--font-text);
          font-size: 15px;
          color: var(--ink-faint);
          border-bottom: 1px solid var(--rule-strong);
        }
        .mcp-ok { font-family: var(--font-text); color: var(--seal); font-size: 15px;}

        .mcp-close {
          margin-top: 20px;
          border-top: 1px solid var(--rule-strong);
          padding: 40px 0 8px;
        }
        .mcp-close-title {
          margin: 0;
          font-size: clamp(28px, 4.4vw, 48px);
          line-height: 1.02;
          max-width: 780px;
        }
        .mcp-close-sub {
          margin: 16px 0 0;
          font-family: var(--font-text);
          font-size: 18px;
          line-height: 1.5;
          color: var(--ink-soft);
          max-width: 520px;
        }
        .mcp-close-ctas {
          margin-top: 28px;
          display: flex;
          gap: 14px;
          flex-wrap: wrap;
        }
        @media (max-width: 480px) {
          .mcp-section { padding: 32px 0; }
        }
      `}</style>
    </PressShell>
  );
}
