'use client';

import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { THREAD, TICK, TOOLTIP } from './look';
import { dollars } from '@/lib/money';
import type { BalanceHistoryBucket } from '@/lib/api';

interface BalanceChartProps {
  data: BalanceHistoryBucket[];
}

export function getBalanceSummary(data: BalanceHistoryBucket[]) {
  if (!data || data.length === 0) return null;
  const bucketTotals = new Map<string, number>();
  for (const b of data) {
    bucketTotals.set(b.bucket, (bucketTotals.get(b.bucket) ?? 0) + parseFloat(b.balance_usd ?? '0'));
  }
  const sorted = Array.from(bucketTotals.entries()).sort(
    ([a], [b]) => new Date(a).getTime() - new Date(b).getTime(),
  );
  if (sorted.length === 0) return null;
  const current = sorted[sorted.length - 1]![1];
  const earliest = sorted[0]![1];
  const deltaAbs = current - earliest;
  const deltaPct = earliest > 0 ? (deltaAbs / earliest) * 100 : 0;
  return { current, deltaAbs, deltaPct, hasDelta: sorted.length > 1 };
}

export function BalanceChart({ data }: BalanceChartProps) {
  // Sum all token balances per time bucket
  const bucketMap = new Map<string, number>();
  for (const d of data) {
    const key = d.bucket;
    bucketMap.set(key, (bucketMap.get(key) ?? 0) + parseFloat(d.balance_usd ?? '0'));
  }

  const chartData = Array.from(bucketMap.entries())
    .sort(([a], [b]) => new Date(a).getTime() - new Date(b).getTime())
    .map(([bucket, value]) => ({
      time: new Date(bucket).getTime(),
      value,
    }));

  const spanMs = chartData.length > 1
    ? chartData[chartData.length - 1]!.time - chartData[0]!.time
    : 0;
  const spanDays = spanMs / (24 * 60 * 60 * 1000);
  const formatTick = (t: number) => {
    const d = new Date(t);
    if (spanDays <= 1) return d.toLocaleTimeString(undefined, { hour: 'numeric' });
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };

  if (chartData.length < 2) {
    return (
      <p className="quiet">The line starts once there are two balance readings.</p>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={240}>
      <LineChart data={chartData} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
        <XAxis
          dataKey="time"
          type="number"
          scale="time"
          domain={['dataMin', 'dataMax']}
          tick={TICK}
          axisLine={false}
          tickLine={false}
          minTickGap={40}
          tickFormatter={formatTick}
        />
        <YAxis
          tick={TICK}
          axisLine={false}
          tickLine={false}
          tickFormatter={(v: number) => `$${v.toLocaleString()}`}
        />
        <Tooltip
          {...TOOLTIP}
          labelFormatter={(label: number) =>
            new Date(label).toLocaleString(undefined, {
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            })
          }
          formatter={(value: number) => [dollars(value), 'Balance']}
        />
        <Line
          type="monotone"
          dataKey="value"
          stroke={THREAD}
          dot={false}
          strokeWidth={2}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
