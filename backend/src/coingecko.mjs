import { getConfig } from './config.mjs';
import { TtlCache, RequestPacer, sleep } from './cache.mjs';

function toNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function stripSolanaPrefix(id) {
  if (typeof id !== 'string') return null;
  return id.startsWith('solana_') ? id.slice('solana_'.length) : id;
}

function formatDexName(dexId) {
  if (!dexId) return 'Solana DEX';
  const known = {
    pumpswap: 'PumpSwap',
    'pump-fun': 'Pump.fun',
    raydium: 'Raydium',
    'raydium-clmm': 'Raydium CLMM',
    'raydium-cpmm': 'Raydium CPMM',
    orca: 'Orca',
    meteora: 'Meteora',
    'meteora-damm-v2': 'Meteora DAMM v2',
    'meteora-dbc': 'Meteora DBC',
    'meteora-dlmm': 'Meteora DLMM',
    whirlpool: 'Orca Whirlpool',
  };
  if (known[dexId]) return known[dexId];
  return dexId
    .split('-')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

function normalizePoolResource(pool, includedMap = new Map()) {
  const attrs = pool?.attributes || {};
  const rels = pool?.relationships || {};

  const baseTokenId = rels?.base_token?.data?.id || null;
  const quoteTokenId = rels?.quote_token?.data?.id || null;
  const dexId = rels?.dex?.data?.id || null;

  const baseTokenObj = baseTokenId ? includedMap.get(`token:${baseTokenId}`) : null;
  const quoteTokenObj = quoteTokenId ? includedMap.get(`token:${quoteTokenId}`) : null;
  const dexObj = dexId ? includedMap.get(`dex:${dexId}`) : null;

  const baseMint = baseTokenObj?.attributes?.address || stripSolanaPrefix(baseTokenId);
  const quoteMint = quoteTokenObj?.attributes?.address || stripSolanaPrefix(quoteTokenId);

  const pc = attrs.price_change_percentage || {};
  const vol = attrs.volume_usd || {};
  const tx = attrs.transactions || {};

  return {
    id: pool?.id || null,
    poolAddress: attrs.address || stripSolanaPrefix(pool?.id),
    name: attrs.name || `${baseTokenObj?.attributes?.symbol || 'TOKEN'} / ${quoteTokenObj?.attributes?.symbol || 'SOL'}`,
    dexId: dexId || 'unknown',
    dexName: dexObj?.attributes?.name || formatDexName(dexId),
    poolCreatedAt: attrs.pool_created_at || null,
    baseToken: {
      address: baseMint,
      name: baseTokenObj?.attributes?.name || (attrs.name ? attrs.name.split('/')[0].trim() : null),
      symbol: baseTokenObj?.attributes?.symbol || (attrs.name ? attrs.name.split('/')[0].trim() : null),
      decimals: baseTokenObj?.attributes?.decimals ?? null,
      imageUrl: baseTokenObj?.attributes?.image_url || null,
      coingeckoCoinId: baseTokenObj?.attributes?.coingecko_coin_id || null,
    },
    quoteToken: {
      address: quoteMint,
      name: quoteTokenObj?.attributes?.name || (attrs.name && attrs.name.includes('/') ? attrs.name.split('/')[1].trim() : null),
      symbol: quoteTokenObj?.attributes?.symbol || (attrs.name && attrs.name.includes('/') ? attrs.name.split('/')[1].trim() : null),
      imageUrl: quoteTokenObj?.attributes?.image_url || null,
      coingeckoCoinId: quoteTokenObj?.attributes?.coingecko_coin_id || null,
    },
    baseTokenPriceUsd: toNum(attrs.base_token_price_usd),
    quoteTokenPriceUsd: toNum(attrs.quote_token_price_usd),
    reserveInUsd: toNum(attrs.reserve_in_usd),
    fdvUsd: toNum(attrs.fdv_usd),
    marketCapUsd: toNum(attrs.market_cap_usd),
    priceChangePct: {
      m5: toNum(pc.m5),
      m15: toNum(pc.m15),
      m30: toNum(pc.m30),
      h1: toNum(pc.h1),
      h6: toNum(pc.h6),
      h24: toNum(pc.h24),
    },
    volumeUsd: {
      m5: toNum(vol.m5),
      m15: toNum(vol.m15),
      m30: toNum(vol.m30),
      h1: toNum(vol.h1),
      h6: toNum(vol.h6),
      h24: toNum(vol.h24),
    },
    transactions: {
      m5: tx.m5 || null,
      m15: tx.m15 || null,
      m30: tx.m30 || null,
      h1: tx.h1 || null,
      h6: tx.h6 || null,
      h24: tx.h24 || null,
    },
  };
}

function buildIncludedMap(included = []) {
  const map = new Map();
  for (const item of included || []) {
    if (item?.type && item?.id) {
      map.set(`${item.type}:${item.id}`, item);
    }
  }
  return map;
}

export class CoinGeckoClient {
  constructor(overrides = {}) {
    this.config = { ...getConfig(), ...overrides };
    this.cache = new TtlCache({ maxEntries: 600 });
    this.onchainPacer = new RequestPacer({ minIntervalMs: this.config.coingeckoMinIntervalMs });
    this.cgDirectoryPacer = new RequestPacer({ minIntervalMs: Math.max(1500, this.config.coingeckoMinIntervalMs) });
    this.lastRateLimitAt = null;
  }

  getModeInfo() {
    return {
      mode: this.config.dataSourceMode,
      tier: this.config.coingeckoTier,
      apiKeyConfigured: Boolean(this.config.coingeckoApiKey),
      onchainBaseUrl: this.config.onchainBaseUrl,
      coingeckoBaseUrl: this.config.coingeckoBaseUrl,
      minIntervalMs: this.config.coingeckoMinIntervalMs,
    };
  }

  _buildHeaders(target = 'onchain') {
    const headers = {
      Accept: 'application/json',
      'User-Agent': 'TailGuard-Solana-Sentinel/1.0 (+https://tailguard.fableim.lol)',
    };
    if (this.config.coingeckoApiKey) {
      if (this.config.coingeckoTier === 'pro') {
        headers['x-cg-pro-api-key'] = this.config.coingeckoApiKey;
      } else if (this.config.coingeckoTier === 'demo' && target === 'directory') {
        headers['x-cg-demo-api-key'] = this.config.coingeckoApiKey;
      }
    }
    return headers;
  }

  async _fetchJson(url, { target = 'onchain', maxRetries = 4 } = {}) {
    const pacer = target === 'directory' ? this.cgDirectoryPacer : this.onchainPacer;
    let lastError = null;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const result = await pacer.schedule(async () => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), this.config.fetchTimeoutMs);
          try {
            const res = await fetch(url, {
              method: 'GET',
              headers: this._buildHeaders(target),
              signal: controller.signal,
            });
            const fetchedAtUtc = new Date().toISOString();
            const text = await res.text();
            let json = null;
            try {
              json = text ? JSON.parse(text) : null;
            } catch {
              json = null;
            }

            if (res.status === 429) {
              this.lastRateLimitAt = fetchedAtUtc;
              const retryAfterSec = Number.parseFloat(res.headers.get('retry-after') || '');
              const err = new Error(`HTTP 429 rate limited on ${url}`);
              err.status = 429;
              err.retryAfterMs = Number.isFinite(retryAfterSec) ? Math.min(Math.max(retryAfterSec * 1000, 3000), 25000) : null;
              err.body = json;
              throw err;
            }

            if (res.status === 404) {
              const err = new Error(`HTTP 404 Not Found: ${url}`);
              err.status = 404;
              err.body = json;
              throw err;
            }

            if (!res.ok) {
              const err = new Error(`HTTP ${res.status} from ${url}: ${text.slice(0, 180)}`);
              err.status = res.status;
              err.body = json;
              throw err;
            }

            return { json, fetchedAtUtc, status: res.status };
          } finally {
            clearTimeout(timer);
          }
        });
        return result;
      } catch (err) {
        lastError = err;
        if (err.status === 404) {
          throw err;
        }
        const retryable = err.status === 429 || err.status >= 500 || err.name === 'AbortError' || err.code === 'ECONNRESET';
        if (!retryable || attempt === maxRetries) {
          throw err;
        }
        const expMs = Math.min(4000 * Math.pow(2, attempt), 22000);
        const backoffMs = err.status === 429 ? Math.max(err.retryAfterMs || 0, expMs) : (err.retryAfterMs || expMs);
        await sleep(backoffMs);
      }
    }

    throw lastError;
  }

  async getTrendingPools({ page = 1, duration = '24h', limit = 20, forceRefresh = false } = {}) {
    const safePage = Math.max(1, Math.min(5, Number(page) || 1));
    const safeDuration = ['5m', '1h', '6h', '24h'].includes(duration) ? duration : '24h';
    const safeLimit = Math.max(1, Math.min(20, Number(limit) || 20));
    const endpoint = `${this.config.onchainBaseUrl}/networks/solana/trending_pools?include=base_token,quote_token,dex&page=${safePage}&duration=${safeDuration}`;
    const cacheKey = `trending:${safePage}:${safeDuration}`;

    const cached = await this.cache.getOrFetch(
      cacheKey,
      90 * 1000,
      async () => {
        const { json, fetchedAtUtc } = await this._fetchJson(endpoint, { target: 'onchain' });
        const includedMap = buildIncludedMap(json?.included);
        const pools = (json?.data || []).map((p) => normalizePoolResource(p, includedMap));
        return {
          feed: 'trending',
          duration: safeDuration,
          endpoint,
          source: 'coingecko_onchain',
          mode: this.config.dataSourceMode,
          fetchedAtUtc,
          pools,
        };
      },
      { forceRefresh }
    );

    return {
      ...cached,
      pools: cached.pools.slice(0, safeLimit),
      totalReturned: Math.min(cached.pools.length, safeLimit),
    };
  }

  async getNewPools({ page = 1, limit = 20, forceRefresh = false } = {}) {
    const safePage = Math.max(1, Math.min(5, Number(page) || 1));
    const safeLimit = Math.max(1, Math.min(20, Number(limit) || 20));
    const endpoint = `${this.config.onchainBaseUrl}/networks/solana/new_pools?include=base_token,quote_token,dex&page=${safePage}`;
    const cacheKey = `new_pools:${safePage}`;

    const cached = await this.cache.getOrFetch(
      cacheKey,
      60 * 1000,
      async () => {
        const { json, fetchedAtUtc } = await this._fetchJson(endpoint, { target: 'onchain' });
        const includedMap = buildIncludedMap(json?.included);
        const pools = (json?.data || []).map((p) => normalizePoolResource(p, includedMap));
        return {
          feed: 'new',
          endpoint,
          source: 'coingecko_onchain',
          mode: this.config.dataSourceMode,
          fetchedAtUtc,
          pools,
        };
      },
      { forceRefresh }
    );

    return {
      ...cached,
      pools: cached.pools.slice(0, safeLimit),
      totalReturned: Math.min(cached.pools.length, safeLimit),
    };
  }

  async getPoolDetail(poolAddress, { forceRefresh = false } = {}) {
    const endpoint = `${this.config.onchainBaseUrl}/networks/solana/pools/${encodeURIComponent(poolAddress)}?include=base_token,quote_token,dex`;
    const cacheKey = `pool:${poolAddress}`;

    return this.cache.getOrFetch(
      cacheKey,
      120 * 1000,
      async () => {
        const { json, fetchedAtUtc } = await this._fetchJson(endpoint, { target: 'onchain' });
        const includedMap = buildIncludedMap(json?.included);
        const pool = json?.data ? normalizePoolResource(json.data, includedMap) : null;
        return {
          found: Boolean(pool),
          endpoint,
          source: 'coingecko_onchain',
          mode: this.config.dataSourceMode,
          fetchedAtUtc,
          pool,
        };
      },
      { forceRefresh }
    );
  }

  async getTokenWithPools(mintAddress, { forceRefresh = false } = {}) {
    const endpoint = `${this.config.onchainBaseUrl}/networks/solana/tokens/${encodeURIComponent(mintAddress)}?include=top_pools`;
    const cacheKey = `token:${mintAddress}`;

    return this.cache.getOrFetch(
      cacheKey,
      150 * 1000,
      async () => {
        try {
          const { json, fetchedAtUtc } = await this._fetchJson(endpoint, { target: 'onchain' });
          const attrs = json?.data?.attributes || {};
          const included = json?.included || [];
          const includedMap = buildIncludedMap(included);

          const topPools = included
            .filter((item) => item?.type === 'pool')
            .map((poolRes) => normalizePoolResource(poolRes, includedMap))
            .sort((a, b) => (b.reserveInUsd || 0) - (a.reserveInUsd || 0));

          return {
            found: Boolean(json?.data),
            endpoint,
            source: 'coingecko_onchain',
            mode: this.config.dataSourceMode,
            fetchedAtUtc,
            token: {
              address: attrs.address || mintAddress,
              name: attrs.name || null,
              symbol: attrs.symbol || null,
              decimals: attrs.decimals ?? null,
              imageUrl: attrs.image_url || null,
              coingeckoCoinId: attrs.coingecko_coin_id || null,
              totalSupply: attrs.total_supply || null,
              normalizedTotalSupply: toNum(attrs.normalized_total_supply),
              priceUsd: toNum(attrs.price_usd),
              fdvUsd: toNum(attrs.fdv_usd),
              marketCapUsd: toNum(attrs.market_cap_usd),
              totalReserveInUsd: toNum(attrs.total_reserve_in_usd),
              volumeUsd24h: toNum(attrs.volume_usd?.h24),
            },
            topPools,
            primaryPool: topPools[0] || null,
          };
        } catch (err) {
          if (err.status === 404) {
            return {
              found: false,
              endpoint,
              source: 'coingecko_onchain',
              mode: this.config.dataSourceMode,
              fetchedAtUtc: new Date().toISOString(),
              token: null,
              topPools: [],
              primaryPool: null,
              error: 'Token not indexed on CoinGecko Onchain / GeckoTerminal yet',
            };
          }
          throw err;
        }
      },
      { forceRefresh }
    );
  }

  async getTokenInfo(mintAddress, { forceRefresh = false } = {}) {
    const endpoint = `${this.config.onchainBaseUrl}/networks/solana/tokens/${encodeURIComponent(mintAddress)}/info`;
    const cacheKey = `token_info:${mintAddress}`;

    return this.cache.getOrFetch(
      cacheKey,
      180 * 1000,
      async () => {
        try {
          const { json, fetchedAtUtc } = await this._fetchJson(endpoint, { target: 'onchain' });
          const attrs = json?.data?.attributes || {};
          const holders = attrs.holders || null;
          const dist = holders?.distribution_percentage || null;
          return {
            found: Boolean(json?.data),
            endpoint,
            source: 'coingecko_onchain',
            mode: this.config.dataSourceMode,
            fetchedAtUtc,
            info: {
              address: attrs.address || mintAddress,
              name: attrs.name || null,
              symbol: attrs.symbol || null,
              decimals: attrs.decimals ?? null,
              imageUrl: attrs.image_url || attrs.image?.large || null,
              coingeckoCoinId: attrs.coingecko_coin_id || null,
              description: attrs.description || null,
              websites: Array.isArray(attrs.websites) ? attrs.websites : [],
              twitterHandle: attrs.twitter_handle || null,
              telegramHandle: attrs.telegram_handle || null,
              discordUrl: attrs.discord_url || null,
              gtScore: toNum(attrs.gt_score),
              gtScoreDetails: attrs.gt_score_details || null,
              gtVerified: Boolean(attrs.gt_verified),
              categories: Array.isArray(attrs.categories) ? attrs.categories : [],
              mintAuthorityReported: attrs.mint_authority ?? null,
              freezeAuthorityReported: attrs.freeze_authority ?? null,
              isHoneypot: attrs.is_honeypot ?? null,
              isNsfw: Boolean(attrs.is_nsfw),
              developerAddress: attrs.developer_address || null,
              developerHoldingPct: toNum(attrs.developer_holding_percentage),
              launchpadDetails: attrs.launchpad_details || null,
              holders: holders
                ? {
                    count: toNum(holders.count),
                    top10Pct: toNum(dist?.top_10),
                    rank11To20Pct: toNum(dist?.['11_20']),
                    rank21To40Pct: toNum(dist?.['21_40']),
                    restPct: toNum(dist?.rest),
                    lastUpdatedUtc: holders.last_updated || fetchedAtUtc,
                  }
                : null,
            },
          };
        } catch (err) {
          if (err.status === 404) {
            return {
              found: false,
              endpoint,
              source: 'coingecko_onchain',
              mode: this.config.dataSourceMode,
              fetchedAtUtc: new Date().toISOString(),
              info: null,
            };
          }
          throw err;
        }
      },
      { forceRefresh }
    );
  }

  async getCoinGeckoDirectoryMetadata(coingeckoCoinId, { forceRefresh = false } = {}) {
    if (!coingeckoCoinId) {
      return {
        listed: false,
        endpoint: null,
        source: 'coingecko_directory',
        fetchedAtUtc: new Date().toISOString(),
        metadata: null,
      };
    }

    const endpoint = `${this.config.coingeckoBaseUrl}/coins/${encodeURIComponent(coingeckoCoinId)}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false`;
    const cacheKey = `cg_coin:${coingeckoCoinId}`;

    try {
      return await this.cache.getOrFetch(
        cacheKey,
        10 * 60 * 1000,
        async () => {
          const { json, fetchedAtUtc } = await this._fetchJson(endpoint, { target: 'directory', maxRetries: 1 });
          return {
            listed: Boolean(json?.id),
            endpoint,
            source: 'coingecko_directory',
            fetchedAtUtc,
            metadata: json
              ? {
                  id: json.id,
                  symbol: json.symbol || null,
                  name: json.name || null,
                  marketCapRank: toNum(json.market_cap_rank),
                  categories: Array.isArray(json.categories) ? json.categories.slice(0, 6) : [],
                  genesisDate: json.genesis_date || null,
                  sentimentVotesUpPct: toNum(json.sentiment_votes_up_percentage),
                  watchlistPortfolioUsers: toNum(json.watchlist_portfolio_users),
                  homepage: json.links?.homepage?.find(Boolean) || null,
                }
              : null,
          };
        },
        { forceRefresh }
      );
    } catch (err) {
      return {
        listed: true,
        coingeckoCoinId,
        endpoint,
        source: 'coingecko_directory',
        fetchedAtUtc: new Date().toISOString(),
        metadata: null,
        degradedReason: err.message,
      };
    }
  }
}
