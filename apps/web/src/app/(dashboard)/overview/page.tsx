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
  } = useApi<FleetOverview>(() => api.getOverview(), []);
  const { data: agents } = useApi<Agent[]>(() => api.getAgents(), []);
  const { data: volumeData } = useApi<TxVolumeBucket[]>(
    () => api.getTxStats({ bucket: '1d', from: since(7) }),
    [],
  );
  const { data: balanceData } = useApi<BalanceHistoryBucket[]>(
    () => api.getBalanceHistory({ bucket: '1d', from: since(30) }),
    [],
  );
  const { data: gasData } = useApi<GasBucket[]>(
    () => api.getGasAnalytics({ bucket: '1d', from: since(7) }),
    [],
  );
  const { data: recentTxs } = useApi<Transaction[]>(
    () => api.getTransactions({ limit: '5' }).then((r) => ({ data: r.data })),
    [],
  );

  const hasVolumeData = volumeData?.some((d) => parseFloat(d.total_volume_usd ?? '0') > 0);
  const hasGasData = gasData?.some((d) => parseFloat(d.total_gas_usd ?? '0') > 0);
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
        <ErrorBanner message={overviewError} onRetry={() => window.location.reload()} />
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
            {balanceData && balanceData.length > 0 ? (
              <BalanceChart data={balanceData} />
            ) : (
              <div className="empty">The first balance reading shows up within the hour.</div>
            )}
          </section>

          <section className="part">
            <div className="part-head">
              <SectionHead level="small" title="Last five transactions" />
              <Link href="/transactions" className="part-link">
                See all
              </Link>
            </div>
            <TxTable transactions={recentTxs ?? []} walletName={walletName} />
          </section>

          <div className="split">
            <section className="part">
              <SectionHead level="small" title="Moved per day" />
              {hasVolumeData ? (
                <VolumeChart data={volumeData!} bucket="1d" />
              ) : (
                <div className="empty">Nothing moved in the last seven days.</div>
              )}
            </section>
            <section className="part">
              <SectionHead level="small" title="Gas per day" />
              {hasGasData ? (
                <GasChart data={gasData!} />
              ) : (
                <div className="empty">No gas spent in the last seven days.</div>
              )}
            </section>
          </div>
        </>
      )}

      <PayoutOffer />
    </div>
  );
}
