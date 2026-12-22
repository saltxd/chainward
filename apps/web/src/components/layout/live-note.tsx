'use client';

import { useTelemetry } from '@/lib/provenance';

/** One quiet line at the foot of the menu: whether what you see is current. */
export function LiveNote() {
  const tel = useTelemetry();
  if (!tel) return null;
  const late = tel.indexerStatus === 'offline' || tel.indexerStatus === 'degraded';
  return (
    <p className={`app-live${late ? ' app-live--late' : ''}`} role="status">
      {late ? 'Updates from Base are running late' : 'Watching Base live'}
    </p>
  );
}
