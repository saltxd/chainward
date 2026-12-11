import type { Metadata } from 'next';
import { DigestClient, type DigestData } from './digest-client';
import { plural } from '@/lib/plural';
import type { AcpWeekStatus } from '@chainward/common/acp-week-status';

const API_URL = process.env.API_INTERNAL_URL || 'http://localhost:8000';

interface HeadlineNumbers {
  /** Null when Virtuals did not report the week. */
  totalRevenue: number | null;
  totalGas: number;
  netProfit: number | null;
  activeAgents: number;
  totalJobs: number | null;
  newAgents: number;
  wow: {
    revenueChange: number | null;
    gasChange: number | null;
    profitChange: number | null;
    activeAgentsChange: number | null;
    jobsChange: number | null;
  };
  acp?: AcpWeekStatus;
}

interface MetaDigest {
  week_start: string;
  week_end: string;
  generated_at: string;
  headline: HeadlineNumbers | null;
}

async function fetchLatestDigest(): Promise<MetaDigest | null> {
  try {
    const res = await fetch(`${API_URL}/api/digest/latest`, {
      next: { revalidate: 300 },
    });
    if (!res.ok) return null;
    const json = await res.json();
    return json.data ?? null;
  } catch {
    return null;
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const digest = await fetchLatestDigest();

  const headline = digest?.headline;
  const hasData = digest != null && headline != null;

  const fmtUsd = (n: number) => n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${Math.round(n)}`;
  const fmtCount = (n: number) => n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n);
  const agents = hasData ? `${headline.activeAgents} active ${plural(headline.activeAgents, 'agent')}` : '';
  // No revenue or jobs for a week Virtuals did not report (null, never "$0, 0 jobs").
  const { totalRevenue, totalJobs } = headline ?? {};
  const description = !hasData
    ? 'Weekly intelligence on the Base agent economy'
    : headline.acp?.reported !== false && totalRevenue != null && totalJobs != null
      ? `${fmtUsd(totalRevenue)} revenue, ${agents}, ${fmtCount(totalJobs)} ${plural(totalJobs, 'job')} — Weekly intelligence on the Base agent economy`
      : `${agents} — Weekly intelligence on the Base agent economy`;

  return {
    title: 'Weekly Agent Economy Digest — ChainWard',
    description,
    // Retired from search: nothing links here any more, but the route keeps working.
    robots: { index: false, follow: true },
    alternates: { canonical: 'https://chainward.ai/base/digest' },
    keywords: [
      'AI agent economy',
      'Base agent digest',
      'weekly agent report',
      'onchain agent analytics',
      'autonomous agent revenue',
    ],
    openGraph: {
      title: 'Base Agent Economy — Weekly Digest',
      description,
      url: 'https://chainward.ai/base/digest',
      type: 'article',
      images: [{ url: 'https://chainward.ai/api/digest/latest/image/headline', width: 1200, height: 675 }],
    },
    twitter: {
      card: 'summary_large_image',
      title: 'Base Agent Economy — Weekly Digest',
      description,
      images: ['https://chainward.ai/api/digest/latest/image/headline'],
    },
  };
}

export default async function DigestPage() {
  let initialData: DigestData | null = null;
  try {
    const res = await fetch(`${API_URL}/api/digest/latest`, {
      next: { revalidate: 300 },
    });
    if (res.ok) {
      const json = await res.json();
      initialData = (json.data as DigestData) ?? null;
    }
  } catch {
    // Render client with no initial data — it will fetch on mount
  }

  return <DigestClient initialData={initialData} />;
}
