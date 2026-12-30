'use client';

import Link from 'next/link';
import {
  api,
  type Agent,
  type FleetOverview,
  type Transaction,
  type TxVolumeBucket,
  type BalanceHistoryBucket,
  type GasBucket,
} from '@/lib/api';
import { useApi } from '@/hooks/use-api';
import { dollars } from '@/lib/money';
import { shortAddress } from '@/lib/when';
import { Skeleton } from '@/components/ui/skeleton';
import { VolumeChart } from '@/components/charts/volume-chart';
import { BalanceChart } from '@/components/charts/balance-chart';
import { GasChart } from '@/components/charts/gas-chart';
import { ErrorBanner } from '@/components/ui/error-banner';
import { Loaded } from '@/components/ui/loaded';
import { OnboardingBanner } from '@/components/onboarding-banner';
import { TxTable } from '@/components/dashboard/tx-table';
import { PayoutOffer } from '@/components/dashboard/payout-offer';
import { SectionHead, StatTile } from '@/components/v2';

const DAY = 24 * 60 * 60 * 1000;
const since = (days: number) => new Date(Date.now() - days * DAY).toISOString();

export default function OverviewPage() {
  const {
    data: overview,
    loading: overviewLoading,
    error: overviewError,
    refetch: refetchOverview,
  } = useApi<FleetOverview>(() => api.getOverview(), []);
  const { data: agents } = useApi<Agent[]>(() => api.getAgents(), []);
  const volume = useApi<TxVolumeBucket[]>(
    () => api.getTxStats({ bucket: '1d', from: since(7) }),
    [],
  );
  const balances = useApi<BalanceHistoryBucket[]>(
    () => api.getBalanceHistory({ bucket: '1d', from: since(30) }),
    [],
  );
  const gas = useApi<GasBucket[]>(
    () => api.getGasAnalytics({ bucket: '1d', from: since(7) }),
    [],
  );
  const recentTxs = useApi<Transaction[]>(
    () => api.getTransactions({ limit: '5' }).then((r) => ({ data: r.data })),
    [],
  );

  const isNew = overview?.agents.total === 0;
  const walletName = (address: string) =>
    agents?.find((a) => a.walletAddress === address)?.agentName ?? shortAddress(address);

  return (
    <div className="page">
      <div className="page-head">
        <SectionHead
          level="page"
          title="Your agents"
          lede={
            isNew
              ? 'Watch a wallet on Base: what it moves, what that costs, and an alert when something goes wrong.'
              : 'What they moved, what it cost, and what they hold on Base.'
          }
        />
      </div>

      {overviewError && (
        <ErrorBanner message={overviewError} onRetry={refetchOverview} />
      )}

      {isNew && <OnboardingBanner />}

      {overviewLoading && <Skeleton className="h-28" />}

      {overview && !isNew && (
        <>
          <div className="stats">
            <StatTile label="Agents watched" value={String(overview.agents.total)} size="md" />
            <StatTile label="Transactions, 24 hours" value={String(overview.transactions24h ?? 0)} size="md" />
            <StatTile label="Gas, 24 hours" value={dollars(overview.gasSpend24h ?? 0)} size="md" />
            <StatTile
              label="Held now"
              value={`$${(overview.totalValue ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
              size="md"
            />
          </div>

          <section className="part">
            <SectionHead level="small" title="What they hold, last 30 days" />
            <Loaded
              from={balances}
              wait="h-64"
              empty={<div className="empty">The first balance reading shows up within the hour.</div>}
            >
              {(data) => <BalanceChart data={data} />}
            </Loaded>
          </section>

          <section className="part">
            <div className="part-head">
              <SectionHead level="small" title="Last five transactions" />
              <Link href="/transactions" className="part-link">
                See all
              </Link>
            </div>
            <Loaded from={recentTxs} empty={<TxTable transactions={[]} walletName={walletName} />}>
              {(data) => <TxTable transactions={data} walletName={walletName} />}
            </Loaded>
          </section>

          <div className="split">
            <section className="part">
              <SectionHead level="small" title="Moved per day" />
              <Loaded
                from={volume}
                isEmpty={(data) => !data.some((d) => parseFloat(d.total_volume_usd ?? '0') > 0)}
                empty={<div className="empty">Nothing moved in the last seven days.</div>}
              >
                {(data) => <VolumeChart data={data} bucket="1d" />}
              </Loaded>
            </section>
            <section className="part">
              <SectionHead level="small" title="Gas per day" />
              <Loaded
                from={gas}
                isEmpty={(data) => !data.some((d) => parseFloat(d.total_gas_usd ?? '0') > 0)}
                empty={<div className="empty">No gas spent in the last seven days.</div>}
              >
                {(data) => <GasChart data={data} />}
              </Loaded>
            </section>
          </div>
        </>
      )}

      <PayoutOffer />
    </div>
  );
}
