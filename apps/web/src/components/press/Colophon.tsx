import Link from 'next/link';
import { X_URL } from '@/lib/siteCopy';
import { NodeClaim, NodeSyncNote } from './NodeClaim';
import { PressDateline } from './PressDateline';

/** The footer of every public page: what we do, who runs it, where things are, and the live line. */
export function Colophon() {
  return (
    <footer className="ph-colophon">
      <div className="ph-colophon-row">
        <div className="ph-colophon-note">
          <p>
            ChainWard reads Base <NodeClaim live="from its own node" neutral="directly" /> and tells
            you what the chain shows: the answer, the reason, and the evidence. It can&apos;t see
            promises made off-chain.
            <NodeSyncNote />
          </p>
          <p className="ph-colophon-who">
            Run by Marley, one person. <a href="mailto:hello@chainward.ai">hello@chainward.ai</a>
          </p>
          <PressDateline />
        </div>
        <nav className="ph-colophon-links" aria-label="Footer">
          <Link href="/screen">Check your list</Link>
          <Link href="/check">Check a wallet</Link>
          <Link href="/decodes">Findings</Link>
          <Link href="/reports">Reports</Link>
          <Link href="/base">Observatory</Link>
          <Link href="/request-brief" prefetch={false}>
            Order a brief
          </Link>
          <Link href="/docs">Docs</Link>
          <Link href="/mcp">For AI agents</Link>
          <Link href="/attest">Attest</Link>
          <a href={X_URL} target="_blank" rel="noopener noreferrer">
            X
          </a>
          <a href="mailto:hello@chainward.ai">Email</a>
          <Link href="/privacy">Privacy</Link>
          {/* The menu has no room for it on a phone. */}
          <Link href="/login" prefetch={false}>
            Connect wallet
          </Link>
        </nav>
      </div>
    </footer>
  );
}
