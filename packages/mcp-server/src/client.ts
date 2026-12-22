export interface ChainWardClientOptions {
  baseUrl?: string;
  apiKey?: string;
  /** Sends the requests. The hosted endpoint answers them in-process; default is the global fetch. */
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
}

export class ChainWardClient {
  private readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly send: (url: string, init: RequestInit) => Promise<Response>;

  constructor(opts: ChainWardClientOptions = {}) {
    this.baseUrl = (opts.baseUrl ?? 'https://api.chainward.ai').replace(/\/$/, '');
    this.apiKey = opts.apiKey;
    this.send = opts.fetch ?? ((url, init) => fetch(url, init));
  }

  async get<T>(path: string): Promise<T> {
    return this.request<T>(path);
  }

  /** POST JSON. Used to start a fresh risk check when no report exists yet. */
  async post<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>(path, body);
  }

  private async request<T>(path: string, jsonBody?: unknown): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;

    const init: RequestInit = { headers };
    if (jsonBody !== undefined) {
      init.method = 'POST';
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(jsonBody);
    }

    const res = await this.send(url, init);
    const body = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      data?: unknown;
      error?: { code?: string; message?: string } | string;
    };

    if (!res.ok || body.success === false) {
      const errMsg =
        typeof body.error === 'string'
          ? body.error
          : body.error?.message ?? `HTTP ${res.status}`;
      throw new ChainWardApiError(errMsg, res.status);
    }
    return body.data as T;
  }
}

export class ChainWardApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = 'ChainWardApiError';
  }
}

export interface LookupResult {
  walletAddress: string;
  isKnownAgent: boolean;
  sources: {
    chainward: { name: string | null; framework: string | null; chain: string } | null;
    acp: {
      name: string | null;
      symbol: string | null;
      role: string | null;
      twitterHandle: string | null;
      hasGraduated: boolean;
    } | null;
  };
  decodes: DecodeRef[];
}

export interface DecodeRef {
  slug: string;
  title: string;
  subtitle: string;
  date: string;
  url: string;
  addresses: string[];
}

export interface AgentProfile {
  agent: {
    walletAddress: string;
    agentName: string | null;
    agentFramework: string | null;
    chain: string;
    createdAt: string;
  };
  stats: {
    txCount24h: number;
    gasSpend24h: number;
    volume24h: number;
    txCount7d: number;
    gasSpend7d: number;
  };
  balanceHistory: unknown[];
  gasHistory: unknown[];
  recentTxs: unknown[];
  decodes: DecodeRef[];
}

export interface AgentEconomics {
  name: string;
  walletAddress: string;
  symbol: string | null;
  role: string | null;
  profilePic: string | null;
  hasGraduated: boolean;
  isOnline: boolean;
  twitterHandle: string | null;
  /** Lifetime revenue as reported by ACP. */
  revenue: number;
  agdp: number;
  jobs: number;
  successRate: number;
  uniqueBuyers: number;
  offerings: unknown;
  lastActiveAt: string | null;
  /** USD value the wallet received on-chain in the last 30 days. */
  revenue30d: number;
  gasCost30d: number;
  txCount30d: number;
  failedTx30d: number;
  /** revenue30d minus gasCost30d. */
  profit30d: number;
  /** revenue30d / gasCost30d, or null with no gas spent. */
  gasEfficiency: number | null;
}
