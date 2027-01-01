import { anthropicToken } from './anthropic-token-220k-pool';
import { fourAgents } from './four-agents-one-wallet';
import { onePot } from './one-pot-22-billion';
import { termix } from './termix-on-chain';
import type { CaseFile } from './types';

const CASES = new Map<string, CaseFile>([termix, fourAgents, anthropicToken, onePot].map((c: CaseFile) => [c.slug, c]));

/** The evidence drawn on a finding's page. Most findings are text only. */
export function getCase(slug: string): CaseFile | null {
  return CASES.get(slug) ?? null;
}
