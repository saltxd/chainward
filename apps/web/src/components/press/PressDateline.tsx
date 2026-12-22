'use client';

import { useTelemetry } from '@/lib/provenance';

/**
 * One live line in the footer: which Base block we are at and where we read it.
 * Provenance rule: it says "our own node" only when the reading came from our
 * node and that node is at head. Otherwise it names the public Base RPC.
 */
export function PressDateline() {
  const tel = useTelemetry();
  const fromOurNode = !!tel?.nodeConfigured && tel.nodeStatus === 'online' && tel.nodeTip != null;
  const block = fromOurNode ? tel.nodeTip : tel?.baseTip;
  const indexerUp = tel ? tel.indexerStatus !== 'offline' && tel.indexerStatus !== 'degraded' : true;

  return (
    <p className="ph-live">
      <span className={`ph-live-dot${indexerUp ? '' : ' ph-live-dot--late'}`} aria-hidden />
      {block ? (
        <>
          Reading Base at block <span className="mono">{block.toLocaleString('en-US')}</span>
          {fromOurNode ? ', from our own node.' : ', from a public Base RPC.'}
        </>
      ) : (
        'Reading Base.'
      )}
      {!indexerUp && ' Our records are running late.'}
    </p>
  );
}
