import type { CaseFile } from '@/cases/types';
import { AgentFlow } from './AgentFlow';
import { AgentProof } from './AgentProof';
import { LinkedWallets } from './LinkedWallets';
import { MoneyFlow } from './MoneyFlow';
import { Twins } from './Twins';

/** A finding's evidence in the order a reader needs it: who is linked, where the money went, and the payments. */
export function CaseFigures({ file, image }: { file: CaseFile; image?: string }) {
  return (
    <>
      <LinkedWallets file={file} image={image} />
      {file.kind === 'agents' ? (
        <>
          <AgentFlow file={file} />
          <AgentProof file={file} />
        </>
      ) : (
        <>
          <MoneyFlow file={file} />
          <Twins file={file} />
        </>
      )}
    </>
  );
}
