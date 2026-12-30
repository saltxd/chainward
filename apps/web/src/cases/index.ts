import { fourAgents } from './four-agents-one-wallet';
import { termix } from './termix-on-chain';
import type { CaseFile } from './types';

const CASES = new Map<string, CaseFile>([termix, fourAgents].map((c) => [c.slug, c]));

/** The evidence drawn on a finding's page. Most findings are text only. */
export function getCase(slug: string): CaseFile | null {
  return CASES.get(slug) ?? null;
}
