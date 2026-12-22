'use client';

import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { BONE, HOVER, TICK, TOOLTIP } from './look';
import type { TxVolumeBucket } from '@/lib/api';

interface VolumeChartProps {
  data: TxVolumeBucket[];
  /** Bucket size the data was fetched with; sets the axis label format. */
  bucket?: '1h' | '1d';
}

// Bars, not a smoothed area: buckets are discrete, and a curve drawn through
// sparse points turns one transfer into a day-long hill.
export function VolumeChart({ data, bucket = '1h' }: VolumeChartProps) {
  const chartData = data.map((d) => ({
    time: new Date(d.bucket).toLocaleDateString(
      undefined,
      bucket === '1d'
        ? { month: 'short', day: 'numeric' }
        : { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' },
    ),
    volume: parseFloat(d.total_volume_usd ?? '0'),
    txCount: d.tx_count,
  }));

  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={chartData} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
        <XAxis
          dataKey="time"
          tick={TICK}
          axisLine={false}
          tickLine={false}
          minTickGap={32}
        />
        <YAxis
          tick={TICK}
          axisLine={false}
          tickLine={false}
          tickFormatter={(v: number) => `$${v.toLocaleString()}`}
        />
        <Tooltip
          cursor={HOVER}
          {...TOOLTIP}
          formatter={(value: number, name: string) => [
            name === 'volume' ? `$${value.toFixed(2)}` : value,
            name === 'volume' ? 'Volume' : 'Transactions',
          ]}
        />
        <Bar dataKey="volume" fill={BONE} maxBarSize={48} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
