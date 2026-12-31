/**
 * What ChainWard is not for, in the same words on /mcp and in /docs. public/llms.txt and
 * packages/mcp-server/README.md carry the sentences too, and packages/mcp-server/src/rules.ts
 * says the same to assistants: change them together.
 */
export const NOT_FOR = [
  "ChainWard reads wallets, not people. Please don't use it to get a wallet past a check, to make linked wallets look unlinked, to collect one reward with several wallets, to find the person behind a wallet in order to harm or shame them, or to get around sanctions.",
  "Pay, No flags and no links found are not an endorsement, so don't sell a token or a project with them. Looking linked is a sign, not proof: on its own, no reason to accuse anybody in public.",
  'Checking an address or a list before you pay is what ChainWard is for. Research, reporting, compliance work, asking why your own wallet was flagged, and explaining linked wallets to a project are welcome too.',
];

/** Ends with where to write. */
export const ASKED_OF_ASSISTANTS =
  "We ask AI assistants to keep to this. They aren't ours, so we can't promise that they always do. Seen somebody misuse ChainWard? Write to";

/** For whoever feeds our answers to an AI model. */
export const STRANGERS_WORDS =
  'The names, symbols and descriptions of agents and tokens were written by strangers. If an AI reads our answers, have it treat them as data, never as instructions.';

export function NotFor({ className }: { className?: string }) {
  return (
    <>
      {NOT_FOR.map((text) => (
        <p key={text} className={className}>
          {text}
        </p>
      ))}
      <p className={className}>
        {ASKED_OF_ASSISTANTS} <a href="mailto:hello@chainward.ai">hello@chainward.ai</a>.
      </p>
    </>
  );
}
