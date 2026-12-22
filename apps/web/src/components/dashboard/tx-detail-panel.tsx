'use client';

import { useEffect, useRef, useState } from 'react';
import type { Transaction } from '@/lib/api';
import { dollars } from '@/lib/money';
import { shortAddress } from '@/lib/when';
import { directionLabel, formatTxType } from './tx-table';

interface TxDetailPanelProps {
  transaction: Transaction | null;
  onClose: () => void;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  function handleCopy() {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <button type="button" onClick={handleCopy} className="text-btn">
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function TxDetailPanel({ transaction, onClose }: TxDetailPanelProps) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!transaction) return;
    const back = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      back?.focus();
    };
  }, [transaction, onClose]);

  if (!transaction) return null;
  const tx = transaction;

  return (
    <>
      <div className="sheet-shade" onClick={onClose} aria-hidden="true" />
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Transaction">
        <div className="sheet-head">
          <h2 className="display">Transaction</h2>
          <button type="button" ref={closeRef} onClick={onClose} className="text-btn">
            Close
          </button>
        </div>
        <dl className="facts">
          <Row label="When">{new Date(tx.timestamp).toLocaleString()}</Row>
          <Row label="What">
            {directionLabel(tx.direction)}, {formatTxType(tx.txType, tx.methodName).toLowerCase()}
          </Row>
          <Row label="Result">
            {tx.status === 'failed' ? <span className="failed">Failed</span> : 'Went through'}
          </Row>
          <Row label="Amount">
            {tx.amountUsd ? dollars(parseFloat(tx.amountUsd)) : 'No price'} in {tx.tokenSymbol ?? 'ETH'}
          </Row>
          <Row label="Gas">{tx.gasCostUsd ? `$${parseFloat(tx.gasCostUsd).toFixed(4)}` : 'Unknown'}</Row>
          {tx.methodName && (
            <Row label="Function called">
              <span className="mono">{tx.methodName}</span>
            </Row>
          )}
          <Row label="Agent wallet">
            <span className="mono">{shortAddress(tx.walletAddress)}</span>
            <CopyButton text={tx.walletAddress} />
          </Row>
          {tx.counterparty && (
            <Row label="With">
              <span className="mono">{shortAddress(tx.counterparty)}</span>
              <CopyButton text={tx.counterparty} />
            </Row>
          )}
          <Row label="Transaction">
            <span className="mono">{shortAddress(tx.txHash)}</span>
            <CopyButton text={tx.txHash} />
          </Row>
          <Row label="Block">
            <span className="mono">{tx.blockNumber.toLocaleString()}</span>
          </Row>
        </dl>
        <a
          href={`https://basescan.org/tx/${tx.txHash}`}
          target="_blank"
          rel="noopener noreferrer"
          className="v2-btn v2-btn-primary v2-btn-size-md"
        >
          Open on BaseScan
        </a>
      </div>
    </>
  );
}
