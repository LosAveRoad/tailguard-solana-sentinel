import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

function parsePositiveInt(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function getConfig() {
  const coingeckoApiKey = (process.env.COINGECKO_API_KEY || '').trim();
  const coingeckoTier = (process.env.COINGECKO_API_TIER || (coingeckoApiKey ? 'pro' : 'public')).trim().toLowerCase();

  let onchainBaseUrl = 'https://api.geckoterminal.com/api/v2';
  let coingeckoBaseUrl = 'https://api.coingecko.com/api/v3';
  let dataSourceMode = 'geckoterminal_public';

  if (coingeckoApiKey && coingeckoTier === 'pro') {
    onchainBaseUrl = (process.env.COINGECKO_ONCHAIN_BASE_URL || 'https://pro-api.coingecko.com/api/v3/onchain').replace(/\/+$/, '');
    coingeckoBaseUrl = (process.env.COINGECKO_PRO_BASE_URL || 'https://pro-api.coingecko.com/api/v3').replace(/\/+$/, '');
    dataSourceMode = 'coingecko_pro_onchain';
  } else if (coingeckoApiKey && coingeckoTier === 'demo') {
    onchainBaseUrl = (process.env.COINGECKO_ONCHAIN_BASE_URL || 'https://api.geckoterminal.com/api/v2').replace(/\/+$/, '');
    coingeckoBaseUrl = (process.env.COINGECKO_DEMO_BASE_URL || 'https://api.coingecko.com/api/v3').replace(/\/+$/, '');
    dataSourceMode = 'coingecko_demo_hybrid';
  }

  const primarySolanaRpc = (process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com').trim();
  const fallbackSolanaRpcs = (process.env.SOLANA_RPC_FALLBACK_URLS || 'https://solana-rpc.publicnode.com')
    .split(',')
    .map((u) => u.trim())
    .filter((u) => u && u !== primarySolanaRpc);

  return {
    rootDir: ROOT_DIR,
    backendDir: path.resolve(ROOT_DIR, 'backend'),
    webDistDir: path.resolve(ROOT_DIR, 'web', 'dist'),
    dbPath: process.env.TAILGUARD_DB_PATH || path.resolve(ROOT_DIR, 'data', 'tailguard.sqlite'),
    host: process.env.HOST || '127.0.0.1',
    port: parsePositiveInt(process.env.PORT, 8105),
    coingeckoApiKey,
    coingeckoTier,
    dataSourceMode,
    onchainBaseUrl,
    coingeckoBaseUrl,
    coingeckoMinIntervalMs: parsePositiveInt(
      process.env.COINGECKO_MIN_INTERVAL_MS,
      dataSourceMode === 'coingecko_pro_onchain' ? 140 : 2100
    ),
    solanaRpcUrl: primarySolanaRpc,
    solanaRpcFallbacks: fallbackSolanaRpcs,
    solanaMinIntervalMs: parsePositiveInt(process.env.SOLANA_MIN_INTERVAL_MS, 250),
    sentinelPollIntervalMs: parsePositiveInt(process.env.SENTINEL_POLL_INTERVAL_MS, 180000),
    sentinelAutoPoll: process.env.SENTINEL_AUTO_POLL !== 'false',
    fetchTimeoutMs: parsePositiveInt(process.env.FETCH_TIMEOUT_MS, 12000),
  };
}
