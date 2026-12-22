import Link from 'next/link';
import { PressShell, Masthead, Colophon } from '@/components/press';
import { proxiedPayersLabel, type ProxiedPayers } from '@/lib/x402Board';
import { PAID_CHECK_PRICE, sellerCheckUrl } from '@/lib/paidChecks';
import { PayCheckRow } from '@/components/pay/PayCheckButton';

const API_INTERNAL_URL = process.env.API_INTERNAL_URL || 'http://localhost:8000';

// Rendered per request (the build can't reach the API); the board fetch itself is cached 30 min.
export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'x402 Seller Board: where Base’s top x402 sellers’ buyers get their USDC',
  description:
    'Every week, Base’s largest x402 sellers by volume, each with a verdict on its demand (real, self-funded, mixed or not enough data) and the money trail behind it: how much traces back to the seller, how much it pays back, whether one wallet funds most buyers. Read from the chain.',
  alternates: { canonical: 'https://chainward.ai/x402' },
  openGraph: {
    title: 'x402 Seller Board',
    description: 'Where Base’s top x402 sellers’ buyers get their USDC. Updated weekly from on-chain data.',
    images: [{ url: '/chainward-og-card.png', width: 1200, height: 630 }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'x402 Seller Board',
    description: 'Where Base’s top x402 sellers’ buyers get their USDC. Updated weekly from on-chain data.',
    images: ['/chainward-og-card.png'],
  },
};

interface Signal {
  id: string;
  title: string;
  evidence: string;
}
interface Report {
  buyers_checked: number;
  via_intermediary_share?: number | null;
  seller_funded: { buyers: number; volume_share: number | null; hops: Record<string, number> };
  paid_back_share: number | null;
  common_first_funder: { address: string; buyer_share: number } | null;
  /** Absent on boards built before payers behind proxies were resolved. */
  proxied_payers?: ProxiedPayers[];
  signals: Signal[];
  /** One line a buyer can act on; absent on boards built before verdicts. */
  verdict?: { label: string; text: string; reason: string; limits: string };
}
interface Row {
  seller: string;
  label: string | null;
  x402scan_7d: { volume_usd: number; settlements: number; buyers: number };
  report: Report | null;
  error?: string;
}
interface Board {
  generated_at: string;
  as_of_block: string;
  check_window_days: number;
  rows: Row[];
}

async function getBoard(): Promise<Board | null> {
  try {
    const res = await fetch(`${API_INTERNAL_URL}/api/x402/board`, { next: { revalidate: 1800 } });
    if (!res.ok) return null;
    return ((await res.json()) as { data: Board }).data;
  } catch {
    return null;
  }
}

const usd = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
const pct = (n: number | null | undefined) => (n == null ? 'n/a' : `${Math.round(n * 100)}%`);
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

function traced(r: Report): string {
  if (r.buyers_checked === 0) return 'none checked';
  const hops = Object.keys(r.seller_funded.hops).map(Number);
  const lo = Math.min(...hops);
  const hi = Math.max(...hops);
  const via = hops.length === 0 ? '' : ` · ${lo === hi ? lo : `${lo}–${hi}`} hop${hi === 1 ? '' : 's'}`;
  return `${r.seller_funded.buyers}/${r.buyers_checked}${via}`;
}

export default async function X402BoardPage() {
  const board = await getBoard();

  return (
    <PressShell>
      <div className="press-wrap">
        <Masthead />

        <section className="xb-hero">
          <h1 className="xb-title press-display">
            Where do their buyers get <em>their USDC?</em>
          </h1>
          <p className="xb-lede">
            x402 lets one program pay another a few cents per request in USDC. This board takes
            Base’s largest x402 sellers by 7-day volume (x402scan’s ranking) and runs each through
            ChainWard’s seller check: for its top 30 buyers, we follow each one’s largest funder back up
            to four hops and see whether the trail reaches the seller. Volume and buyer counts say how
            much moved. This says whose money it was.
          </p>
          {board && (
            <div className="xb-meta">
              <span>updated {new Date(board.generated_at).toUTCString().slice(5, 22)} UTC</span>
              <span>block {Number(board.as_of_block).toLocaleString('en-US')}</span>
              <span>{board.check_window_days}-day funding window</span>
            </div>
          )}
          <aside className="xb-seller" aria-label="x402 endpoint watch">
            <span className="press-label">For x402 sellers</span>
            <p className="xb-seller-p">
              <strong>Is one of these yours? We can check it daily.</strong> A standard x402 buyer tries each
              of your paid endpoints every day, without paying, and we email you the day a payment would fail,
              with the field to fix. First check free, then $10 a month.{' '}
              <Link className="press-link" href="/x402/watch">
                x402 endpoint watch →
              </Link>
            </p>
          </aside>
        </section>

        <hr className="press-rule" />

        {!board ? (
          <section className="xb-section">
            <p className="xb-p">The first board is being built. Check back shortly.</p>
          </section>
        ) : (
          <section className="xb-section">
            <div className="xb-scroll">
              <table className="xb-table">
                <colgroup>
                  <col className="xb-c-n" />
                  <col className="xb-c-seller" />
                  <col className="xb-c-vol" />
                  <col className="xb-c-verdict" />
                  <col />
                  <col />
                  <col />
                  <col />
                  <col className="xb-c-signals" />
                  <col />
                </colgroup>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Seller (x402scan label)</th>
                    <th>7-day volume</th>
                    <th>Verdict</th>
                    <th>Top buyers tracing back to seller</th>
                    <th>Share of their volume</th>
                    <th>Sent back to buyers</th>
                    <th>Largest common funder</th>
                    <th>Signals</th>
                    <th>Fresh check</th>
                  </tr>
                </thead>
                <tbody>
                  {board.rows.map((row, i) => (
                    <PayCheckRow
                      key={row.seller}
                      resource={sellerCheckUrl(row.seller)}
                      label={`Seller check for ${row.label ?? short(row.seller)}`}
                      price={PAID_CHECK_PRICE.seller}
                      colSpan={9}
                    >
                      <td>{i + 1}</td>
                      <td>
                        <a
                          className="xb-addr"
                          href={`https://base.blockscout.com/address/${row.seller}`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {row.label ?? <span className="mono">{short(row.seller)}</span>}
                        </a>
                        {row.label && <div className="xb-sub mono">{short(row.seller)}</div>}
                      </td>
                      <td>
                        {usd(row.x402scan_7d.volume_usd)}
                        <div className="xb-sub">{row.x402scan_7d.buyers.toLocaleString('en-US')} buyers</div>
                      </td>
                      {row.report ? (
                        <>
                          <td>
                            {row.report.verdict ? (
                              <span className={`xb-verdict xb-verdict--${row.report.verdict.label}`} title={row.report.verdict.reason}>
                                {row.report.verdict.text}
                                <span className="xb-sub">{row.report.verdict.reason}</span>
                              </span>
                            ) : (
                              <span className="xb-none">built before verdicts</span>
                            )}
                          </td>
                          <td>
                            {traced(row.report)}
                            {(row.report.proxied_payers ?? []).map((p) => (
                              <div key={p.proxy} className="xb-sub">
                                {proxiedPayersLabel(p)}
                              </div>
                            ))}
                            {(row.report.via_intermediary_share ?? 0) >= 0.5 && (
                              <div className="xb-sub">
                                {pct(row.report.via_intermediary_share)} arrives via a proxy or exchange; payers
                                behind it not traced
                              </div>
                            )}
                          </td>
                          <td>{pct(row.report.seller_funded.volume_share)}</td>
                          <td>{pct(row.report.paid_back_share)}</td>
                          <td>
                            {row.report.common_first_funder
                              ? `${pct(row.report.common_first_funder.buyer_share)} of buyers`
                              : 'none'}
                          </td>
                          <td>
                            {row.report.signals.length === 0 ? (
                              <span className="xb-none">none raised</span>
                            ) : (
                              row.report.signals.map((s) => (
                                <span key={s.id} className="xb-chip" title={s.evidence}>
                                  {s.title}
                                </span>
                              ))
                            )}
                          </td>
                        </>
                      ) : (
                        <td colSpan={6} className="xb-none">
                          check did not complete this week
                        </td>
                      )}
                    </PayCheckRow>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <hr className="press-rule" />

        <section className="xb-section">
          <h2 className="press-h2">How to read it</h2>
          <p className="xb-p">
            <strong>Top buyers tracing back to seller</strong>: of the seller’s 30 largest buyers in the
            last 30 days, how many reach the seller’s own address by following their largest funder (at
            most four hops, stopping at exchanges and other high-throughput hubs; a busy wallet that got
            most of its money from the seller, such as a second payTo (the address a seller tells x402
            buyers to pay), counts as the seller’s). A
            seller whose revenue funds its buyers can show any buyer count; this column shows how much of
            it does. Payments delivered by a facilitator proxy (Meridian, Fluxa) count as their real
            payer’s: x402scan names the payer and the chain confirms it on a sample of receipts. Payments
            through an exchange or another high-throughput address are not counted as buyers, and the
            payers behind them are not traced.{' '}
            <strong>Sent back to buyers</strong>: USDC the seller transferred to its own buyers, as a share
            of what it received. <strong>Largest common funder</strong>: the share of top buyers whose
            largest funder is the same wallet, which can be an app seeding its users’ wallets.
          </p>
          <p className="xb-p">
            Rankings, 7-day volume and buyer counts are x402scan’s public figures; labels are x402scan’s
            origin labels, not ownership claims. Funding is read from Base via Alchemy. The board
            describes where USDC moved, never why, and a common funder can be a legitimate faucet,
            exchange or custodian. The verdict is on the demand the check could see within its limits,
            not on the project or the people behind it. The method and worked cases are in{' '}
            <Link className="press-link" href="/decodes/x402-on-base">
              the x402-on-Base decode
            </Link>
            .
          </p>
        </section>

        <hr className="press-rule" />

        <section className="xb-section">
          <h2 className="press-h2">Check any seller</h2>
          <p className="xb-p">
            Before your agent pays an x402 seller, run the same check on its payTo:{' '}
            <span className="mono">GET api.chainward.ai/api/risk/seller-demand?address=0x…</span>, 0.10
            USDC over x402, not charged if the check fails. For a seller on the board, the button on its row
            runs it from your wallet.{' '}
            <Link className="press-link" href="/attest">
              More on ChainWard’s checks
            </Link>
            .
          </p>
        </section>

        <Colophon />
      </div>

      <style>{`
        .xb-hero { padding: 44px 0 36px; }
        .xb-title { margin: 16px 0 0; font-size: clamp(34px, 5.2vw, 62px); line-height: 1.08; letter-spacing: -0.01em; max-width: 900px; }
        .xb-title em { font-style: italic; color: var(--oxblood); }
        .xb-lede { margin: 22px 0 0; font-family: var(--font-text); font-size: 19px; line-height: 1.55; color: var(--ink-soft); max-width: 700px; }
        .xb-meta { margin-top: 20px; display: flex; gap: 10px 22px; flex-wrap: wrap; font-family: var(--font-text); font-size: 15px;color: var(--ink-faint); }
        .xb-section { padding: 36px 0; }
        .xb-p { margin: 16px 0 0; font-family: var(--font-text); font-size: 17px; line-height: 1.6; color: var(--ink-soft); max-width: 760px; }
        .xb-p strong { color: var(--ink); font-weight: 640; }
        .xb-scroll { overflow-x: auto; }
        .xb-table { width: 100%; border-collapse: collapse; font-size: 15px; min-width: 1090px; font-variant-numeric: tabular-nums; }
        .xb-c-n { width: 28px; }
        .xb-c-seller { width: 158px; }
        .xb-c-vol { width: 92px; }
        .xb-c-verdict { width: 226px; }
        .xb-c-signals { width: 176px; }
        .xb-table th { text-align: left; font-family: var(--font-text); font-size: 15px;color: var(--ink-faint); border-bottom: 1px solid var(--rule-strong); padding: 10px 12px 10px 0; font-weight: 400; line-height: 1.3; vertical-align: bottom; }
        .xb-table td { font-family: var(--font-text); line-height: 1.45; color: var(--ink-soft); border-bottom: 1px solid var(--rule); padding: 14px 12px 14px 0; vertical-align: top; }
        .xb-table tr:hover td { background: var(--oxblood-wash); }
        .xb-addr { color: var(--ink); text-decoration: none; }
        .xb-addr:hover { color: var(--oxblood); }
        .xb-sub { color: var(--ink-faint); font-size: 15px; margin-top: 2px; }
        .xb-chip { display: block; margin: 0 0 6px; padding-left: 12px; border-left: 2px solid var(--thread); font-size: 15px; line-height: 1.35; color: var(--ink); cursor: help; }
        .xb-verdict { display: block; font-weight: 640; color: var(--ink); }
        .xb-verdict .xb-sub { display: block; font-weight: 400; margin-top: 2px; }
        .xb-verdict--self_funded_demand { color: var(--oxblood); }
        .xb-none { color: var(--ink-faint); }
        .xb-seller { margin-top: 26px; max-width: 760px; border: 1px solid var(--rule-strong); padding: 16px 20px; }
        .xb-seller-p { margin: 8px 0 0; font-family: var(--font-text); font-size: 16px; line-height: 1.55; color: var(--ink-soft); }
        .xb-seller-p strong { color: var(--ink); font-weight: 640; }
      `}</style>
    </PressShell>
  );
}
