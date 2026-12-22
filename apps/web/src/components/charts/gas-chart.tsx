'use client';

import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { BONE, HOVER, TICK, TOOLTIP } from './look';
import type { GasBucket } from '@/lib/api';

interface GasChartProps {
  data: GasBucket[];
}

export function GasChart({ data }: GasChartProps) {
  const chartData = data.map((d) => ({
    time: new Date(d.bucket).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    }),
    gas: parseFloat(d.total_gas_usd ?? '0'),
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
          tickFormatter={(v: number) =>
            v === 0 ? '$0' : v < 0.01 ? `$${v.toFixed(4)}` : `$${v.toFixed(2)}`
          }
        />
        <Tooltip
          cursor={HOVER}
          {...TOOLTIP}
          formatter={(value: number, name: string) => [
            name === 'gas' ? `$${value.toFixed(4)}` : value,
            name === 'gas' ? 'Gas' : 'Transactions',
          ]}
        />
        <Bar dataKey="gas" fill={BONE} maxBarSize={48} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
