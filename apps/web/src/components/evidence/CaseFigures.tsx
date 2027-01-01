import type { CaseFile } from '@/cases/types';
import { AgentFlow } from './AgentFlow';
import { AgentProof } from './AgentProof';
import { LinkedWallets } from './LinkedWallets';
import { MoneyFlow } from './MoneyFlow';
import { Seen } from './Seen';
import { Traders } from './Traders';
import { Twins } from './Twins';

/** A finding's evidence in the order a reader needs it: who is linked, where the money went, and the payments. */
export function CaseFigures({ file, image }: { file: CaseFile; image?: string }) {
  return (
    <>
      <LinkedWallets file={file} image={image} />
      {file.kind === 'trades' && <Traders crowd={file.crowd} />}
      {file.kind === 'strand' && <Seen seen={file.seen} />}
      {file.kind === 'agents' && (
        <>
          <AgentFlow file={file} />
          <AgentProof file={file} />
        </>
      )}
      {file.kind === 'threads' && (
        <>
          <MoneyFlow file={file} />
          <Twins file={file} />
        </>
      )}
    </>
  );
}
