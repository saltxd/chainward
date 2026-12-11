import { createPublicClient, http, fallback, type PublicClient } from 'viem';
import { base } from 'viem/chains';
import { getEnv } from '../config.js';
import { logger } from './logger.js';
import { rpcErrorSummary } from './rpcError.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _client: any = null;

export function getBaseClient(): PublicClient {
  if (!_client) {
    const env = getEnv();
    const primary = http(env.BASE_RPC_URL, { timeout: 5_000 });
    const tertiary = http(env.BASE_RPC_TERTIARY_URL, { timeout: 15_000 });

    let transport;
    if (env.BASE_RPC_FALLBACK_URL) {
      const secondary = http(env.BASE_RPC_FALLBACK_URL, { timeout: 10_000 });
      transport = fallback([primary, secondary, tertiary], { rank: false });
    } else {
      transport = fallback([primary, tertiary], { rank: false });
    }

    _client = createPublicClient({
      chain: base,
      transport,
      batch: { multicall: true },
    });

    // Log each transport that fails, so the cause is visible: the fallback rethrows only the last transport's
    // error. viem spreads the transport's value onto client.transport (there is no client.transport.value), and
    // the URL path can carry a provider key, so log the host only.
    _client.transport.onResponse?.((args: { method: string; status: string; error?: Error; transport: { value?: { url?: string } } }) => {
      if (args.status === 'error') {
        logger.warn({
          method: args.method,
          host: rpcHost(args.transport?.value?.url),
          error: rpcErrorSummary(args.error),
        }, 'Base RPC transport failed');
      }
    });
  }
  return _client as PublicClient;
}

function rpcHost(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).host;
  } catch {
    return undefined;
  }
}
