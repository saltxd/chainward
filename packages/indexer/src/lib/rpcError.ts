/**
 * A one-line summary of a viem RPC error for logs: the HTTP status and the provider's own words
 * (e.g. `HTTP 429: request limit reached`). viem's first message line is only "RPC Request failed.",
 * and its full message carries the request URL, whose path can hold a provider key.
 */
export function rpcErrorSummary(err: unknown): string | undefined {
  if (!(err instanceof Error)) return err === undefined ? undefined : String(err).slice(0, 200);
  const e = err as Error & { shortMessage?: string; details?: string; status?: number };
  const what = e.details || e.shortMessage || e.message.split('\n')[0];
  return (e.status ? `HTTP ${e.status}: ${what}` : what)?.slice(0, 200);
}
