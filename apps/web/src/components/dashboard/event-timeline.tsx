'use client';

import { api, type AgentEvent } from '@/lib/api';
import { useApi } from '@/hooks/use-api';
import { Skeleton } from '@/components/ui/skeleton';
import { shortTime } from '@/lib/when';

/** "trade.stop_tightened" → "Trade stop tightened" */
function eventLabel(eventType: string): string {
  const words = eventType.replace(/[._]+/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function isError(eventType: string): boolean {
  return /error|fail|invalidated/.test(eventType);
}

export function EventTimeline({ agentId }: { agentId: number }) {
  const { data: events, loading } = useApi<AgentEvent[]>(
    () => api.getAgentEvents(agentId, { limit: '50' }),
    [agentId],
  );

  if (loading) return <Skeleton className="h-32" />;

  if (!events?.length) {
    return (
      <div className="empty">
        <p>
          <strong>Nothing sent yet.</strong> Your agent can post its own events here with an API key
          from Settings.
        </p>
      </div>
    );
  }

  return (
    <ol className="log">
      {events.map((event, i) => {
        const payload = JSON.stringify(event.payload);
        return (
          <li key={i}>
            <time dateTime={event.timestamp}>{shortTime(event.timestamp)}</time>
            <span className={isError(event.eventType) ? 'failed' : undefined}>{eventLabel(event.eventType)}</span>
            {payload !== '{}' && <code title={payload}>{payload}</code>}
          </li>
        );
      })}
    </ol>
  );
}
