/**
 * Generate a URL-safe slug for an agent.
 * Used for chainward.ai/base/<slug> routes.
 *
 * Rules:
 *  - lowercase
 *  - strip diacritics (NFKD normalize)
 *  - keep only [a-z0-9], collapse other chars to a single dash
 *  - trim leading/trailing dashes, collapse runs
 *  - fall back to `agent-<first-8-of-wallet>` when name yields empty slug
 *  - cap at 60 chars
 */
export function agentSlug(name: string | null | undefined, walletAddress: string): string {
  const fromName = (name ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036F]/g, '') // strip combining marks
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '');

  if (fromName.length > 0) return fromName;

  const cleaned = walletAddress.replace(/^0x/i, '').toLowerCase().slice(0, 8);
  return `agent-${cleaned}`;
}

/**
 * The slug for an agent whose plain slug already belongs to another wallet's
 * public observatory page: `-` plus the first 8 hex chars of its own wallet,
 * lowercased, as migrations 0013 and 0025 disambiguate. The name part is
 * shortened when needed so the result stays within 60 chars and the suffix is
 * never cut off.
 */
export function walletSuffixedSlug(slug: string, walletAddress: string): string {
  const suffix = `-${walletAddress.replace(/^0x/i, '').toLowerCase().slice(0, 8)}`;
  const base = slug.slice(0, 60 - suffix.length).replace(/-+$/, '');
  return `${base || 'agent'}${suffix}`;
}
