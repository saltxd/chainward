'use client';

import { api, type AgentEvent } from '@/lib/api';
import { useApi } from '@/hooks/use-api';
import { Loaded } from '@/components/ui/loaded';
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
  const events = useApi<AgentEvent[]>(
    () => api.getAgentEvents(agentId, { limit: '50' }),
    [agentId],
  );

  return (
    <Loaded
      from={events}
      wait="h-32"
      empty={
        <div className="empty">
          <p>
            <strong>Nothing sent yet.</strong> Your agent can post its own events here with an API key
            from Settings.
          </p>
        </div>
      }
    >
      {(list) => (
        <ol className="log">
          {list.map((event, i) => {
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
      )}
    </Loaded>
  );
}
