// Anybody can name a token or list an agent, so a name can be an order to the assistant that
// reads it, visible or not. What is cut here never reaches it.

/** Enough for nearly every name, and too short for a whole address (42 characters). */
const LONGEST = 40;
const OFFERS_SHOWN = 20;

/** Line breaks, control characters, and what a reader can't see (zero-width, tags, variation selectors). */
const UNSEEN = /[\s\p{C}\p{Default_Ignorable_Code_Point}]+/gu;

/** Fields that hold no stranger's words and are longer than a name: addresses, hashes, raw amounts, our own Decodes. */
const KEPT_WHOLE = new Set([
  'walletAddress',
  'wallet_address',
  'counterparty',
  'token_address',
  'txHash',
  'tx_hash',
  'balance_raw',
  'decodes',
]);

/** A stranger's text on one line, without what can't be seen, and cut to the length of a name. */
export function shortName(text: string): string {
  const seen = [...text.replace(UNSEEN, ' ').trim()];
  return seen.length > LONGEST ? `${seen.slice(0, LONGEST - 1).join('')}…` : seen.join('');
}

/** A slug is made from the agent's name, so an order fits in it too. A cut one would be a dead link. */
const isLongSlug = (key: string, value: unknown) => key === 'slug' && typeof value === 'string' && shortName(value) !== value;

/**
 * An answer about agents with every text in it cut to a name, except the fields above, and
 * without an agent's slug when it is longer than that. A field the API adds later is cut too,
 * until it is named there.
 */
export function withShortNames(value: unknown, wallet?: unknown): unknown {
  if (typeof value === 'string') return value === wallet ? value : shortName(value);
  if (Array.isArray(value)) return value.map((v) => withShortNames(v));
  if (value === null || typeof value !== 'object') return value;
  const fields = value as Record<string, unknown>;
  // An agent without a name goes by its address.
  const own = fields.walletAddress ?? fields.wallet_address;
  return Object.fromEntries(
    Object.entries(fields)
      .filter(([k, v]) => !isLongSlug(k, v))
      .map(([k, v]) => [k, KEPT_WHOLE.has(k) ? v : withShortNames(v, own)]),
  );
}

/** What an agent sells, by name and price. Its descriptions run to thousands of characters that anybody can write. */
export function offersByName(offerings: unknown): Array<{ name?: string; priceUsd?: string | number }> {
  if (!Array.isArray(offerings)) return [];
  return offerings.slice(0, OFFERS_SHOWN).map((o: { name?: unknown; priceUsd?: unknown } | null) => ({
    ...(typeof o?.name === 'string' ? { name: shortName(o.name) } : {}),
    ...(typeof o?.priceUsd === 'number' ? { priceUsd: o.priceUsd } : typeof o?.priceUsd === 'string' ? { priceUsd: shortName(o.priceUsd) } : {}),
  }));
}
