import { getConfig } from './config.mjs';
import { TtlCache, RequestPacer, sleep } from './cache.mjs';

const BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export const SPL_TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

// Well-known Solana AMM / DEX vault authorities used to distinguish LP vaults from whale wallets
export const KNOWN_LP_AUTHORITIES = new Set([
  '5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1', // Raydium Authority V4
  'GpMZbSM2GgvTKHJirzeGfMFoaZ8UR2X7F4v8vHTvxFbL', // Raydium Vault Authority 2
  'WLHv2UAZm6z4KyaaELi5pjdbJh6RESMva1Rnn8pJVVh', // Raydium Launchlab
  '39azUYFWPz3VHgKCf3VChUwbpURdCHRxjWVowf5jUJjg', // Pump.fun Migration
  'Ce6TQqeHC9p8KetsN6JsjHK7UTZk7nasjjnr7XxXp9F1', // Pump.fun Fee/Authority
]);

export function isValidSolanaAddress(address) {
  return typeof address === 'string' && BASE58_REGEX.test(address.trim());
}

function redactEndpoint(url) {
  try {
    const parsed = new URL(url);
    if (parsed.searchParams.has('api-key')) parsed.searchParams.set('api-key', '***');
    if (parsed.searchParams.has('apiKey')) parsed.searchParams.set('apiKey', '***');
    return parsed.toString();
  } catch {
    return url;
  }
}

export class SolanaRpcClient {
  constructor(overrides = {}) {
    this.config = { ...getConfig(), ...overrides };
    this.cache = new TtlCache({ maxEntries: 500 });
    this.pacer = new RequestPacer({ minIntervalMs: this.config.solanaMinIntervalMs });
    this.reqId = 1;
  }

  getEndpointInfo() {
    return {
      primary: redactEndpoint(this.config.solanaRpcUrl),
      fallbacks: this.config.solanaRpcFallbacks.map(redactEndpoint),
      customRpcConfigured: this.config.solanaRpcUrl !== 'https://api.mainnet-beta.solana.com',
    };
  }

  async _rpcCall(method, params, { allowFallback = true, maxRetries = 2 } = {}) {
    const endpoints = allowFallback
      ? [this.config.solanaRpcUrl, ...this.config.solanaRpcFallbacks]
      : [this.config.solanaRpcUrl];

    let lastErr = null;

    for (const endpoint of endpoints) {
      for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
        try {
          const payload = await this.pacer.schedule(async () => {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), this.config.fetchTimeoutMs);
            try {
              const id = this.reqId++;
              const res = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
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

              if (res.status === 429 || json?.error?.code === 429 || json?.error?.code === -32029) {
                const err = new Error(json?.error?.message || `Solana RPC 429 rate limited on ${method}`);
                err.code = json?.error?.code || 429;
                err.rateLimited = true;
                err.endpoint = redactEndpoint(endpoint);
                throw err;
              }

              if (!res.ok) {
                const err = new Error(`Solana RPC HTTP ${res.status} on ${method}`);
                err.code = res.status;
                err.endpoint = redactEndpoint(endpoint);
                throw err;
              }

              if (json?.error) {
                const err = new Error(json.error.message || `Solana RPC error on ${method}`);
                err.code = json.error.code;
                err.rpcError = json.error;
                err.endpoint = redactEndpoint(endpoint);
                throw err;
              }

              return {
                result: json.result,
                slot: json?.result?.context?.slot ?? null,
                fetchedAtUtc,
                endpoint: redactEndpoint(endpoint),
              };
            } finally {
              clearTimeout(timer);
            }
          });
          return payload;
        } catch (err) {
          lastErr = err;
          // If public RPC explicitly rejects indexed method (-32602 or 429 on specific RPC call), don't waste 5 retries
          const isMethodBlocked =
            err.code === -32602 ||
            (err.rateLimited && /specific RPC call/i.test(err.message || ''));
          if (isMethodBlocked) {
            break;
          }
          if (attempt < maxRetries) {
            await sleep(450 * (attempt + 1));
          }
        }
      }
    }

    throw lastErr;
  }

  async getMintAccountInfo(mintAddress, { forceRefresh = false } = {}) {
    if (!isValidSolanaAddress(mintAddress)) {
      throw new Error(`Invalid Solana address format: ${mintAddress}`);
    }

    const cacheKey = `mint:${mintAddress}`;
    return this.cache.getOrFetch(
      cacheKey,
      120 * 1000,
      async () => {
        const { result, slot, fetchedAtUtc, endpoint } = await this._rpcCall(
          'getAccountInfo',
          [mintAddress, { encoding: 'jsonParsed', commitment: 'confirmed' }],
          { allowFallback: true, maxRetries: 2 }
        );

        const value = result?.value;
        if (!value) {
          return {
            exists: false,
            isMint: false,
            mint: mintAddress,
            solanaSlot: slot,
            fetchedAtUtc,
            endpoint: `${endpoint}#getAccountInfo`,
          };
        }

        const parsed = value?.data?.parsed || null;
        const ownerProgram = value.owner || null;
        const isMint = parsed?.type === 'mint';
        const info = isMint ? parsed.info || {} : {};
        const programName = value?.data?.program || (ownerProgram === TOKEN_2022_PROGRAM_ID ? 'spl-token-2022' : 'spl-token');
        const tokenStandard = ownerProgram === TOKEN_2022_PROGRAM_ID ? 'Token-2022' : ownerProgram === SPL_TOKEN_PROGRAM_ID ? 'SPL Token' : ownerProgram || 'Unknown';

        const supplyRaw = info.supply !== undefined ? String(info.supply) : null;
        const decimals = typeof info.decimals === 'number' ? info.decimals : null;
        let supplyUi = null;
        if (supplyRaw !== null && decimals !== null) {
          try {
            const big = BigInt(supplyRaw);
            // Safe float conversion for display & percentage calculations
            supplyUi = Number(big) / 10 ** decimals;
          } catch {
            supplyUi = Number(supplyRaw) / 10 ** decimals;
          }
        }

        const rawExtensions = Array.isArray(info.extensions) ? info.extensions : [];
        const extensions = rawExtensions.map((ext) => ({
          name: ext?.extension || 'unknown',
          state: ext?.state || null,
        }));

        const permanentDelegateExt = extensions.find((e) => e.name === 'permanentDelegate');
        const transferHookExt = extensions.find((e) => e.name === 'transferHook');
        const transferFeeExt = extensions.find((e) => e.name === 'transferFeeConfig');
        const defaultStateExt = extensions.find((e) => e.name === 'defaultAccountState');
        const metadataExt = extensions.find((e) => e.name === 'tokenMetadata');

        const transferFeeBps =
          transferFeeExt?.state?.newerTransferFee?.transferFeeBasisPoints ??
          transferFeeExt?.state?.olderTransferFee?.transferFeeBasisPoints ??
          null;

        return {
          exists: true,
          isMint,
          accountType: parsed?.type || 'raw',
          mint: mintAddress,
          ownerProgram,
          programName,
          tokenStandard,
          lamports: value.lamports ?? null,
          space: value.space ?? value?.data?.space ?? null,
          isInitialized: Boolean(info.isInitialized),
          mintAuthority: info.mintAuthority ?? null,
          freezeAuthority: info.freezeAuthority ?? null,
          decimals,
          supplyRaw,
          supplyUi,
          extensions,
          extensionFlags: {
            hasPermanentDelegate: Boolean(permanentDelegateExt?.state?.delegate),
            permanentDelegate: permanentDelegateExt?.state?.delegate || null,
            hasTransferHook: Boolean(transferHookExt?.state?.programId),
            transferHookProgramId: transferHookExt?.state?.programId || null,
            transferFeeBps: transferFeeBps !== null ? Number(transferFeeBps) : null,
            defaultAccountState: defaultStateExt?.state?.accountState || null,
            onchainName: metadataExt?.state?.name || null,
            onchainSymbol: metadataExt?.state?.symbol || null,
            onchainUri: metadataExt?.state?.uri || null,
            metadataUpdateAuthority: metadataExt?.state?.updateAuthority || null,
          },
          solanaSlot: slot,
          fetchedAtUtc,
          endpoint: `${endpoint}#getAccountInfo`,
        };
      },
      { forceRefresh }
    );
  }

  async getTokenLargestAccounts(mintAddress, { knownPoolAddresses = [], supplyRaw = null, forceRefresh = false } = {}) {
    if (!isValidSolanaAddress(mintAddress)) {
      throw new Error(`Invalid Solana address format: ${mintAddress}`);
    }

    const cacheKey = `largest:${mintAddress}`;
    return this.cache.getOrFetch(
      cacheKey,
      180 * 1000,
      async () => {
        try {
          const { result, slot, fetchedAtUtc, endpoint } = await this._rpcCall(
            'getTokenLargestAccounts',
            [mintAddress, { commitment: 'confirmed' }],
            { allowFallback: false, maxRetries: 1 }
          );

          const rawAccounts = Array.isArray(result?.value) ? result.value : [];
          const topAddresses = rawAccounts.slice(0, 10).map((a) => a.address);

          // Resolve owners of top token accounts in a single batched getMultipleAccounts RPC call
          let ownerMap = new Map();
          if (topAddresses.length > 0) {
            try {
              const multi = await this._rpcCall(
                'getMultipleAccounts',
                [topAddresses, { encoding: 'jsonParsed', commitment: 'confirmed' }],
                { allowFallback: true, maxRetries: 1 }
              );
              const vals = multi?.result?.value || [];
              vals.forEach((acc, idx) => {
                const owner = acc?.data?.parsed?.info?.owner || null;
                if (owner) ownerMap.set(topAddresses[idx], owner);
              });
            } catch {
              // Non-fatal: continue with raw token account addresses
            }
          }

          const knownSet = new Set([...knownPoolAddresses.filter(Boolean), ...KNOWN_LP_AUTHORITIES]);
          const totalSupplyNum = supplyRaw ? Number(supplyRaw) : null;

          const accounts = rawAccounts.slice(0, 10).map((item, idx) => {
            const owner = ownerMap.get(item.address) || null;
            const amountRaw = String(item.amount || '0');
            const pctOfSupply =
              totalSupplyNum && totalSupplyNum > 0
                ? Number(((Number(amountRaw) / totalSupplyNum) * 100).toFixed(4))
                : null;
            const isLiquidityPool = Boolean(
              knownSet.has(item.address) || (owner && knownSet.has(owner))
            );
            return {
              rank: idx + 1,
              tokenAccount: item.address,
              owner,
              amountRaw,
              uiAmount: item.uiAmount ?? (item.uiAmountString ? Number(item.uiAmountString) : null),
              pctOfSupply,
              isLiquidityPool,
            };
          });

          const nonLpAccounts = accounts.filter((a) => !a.isLiquidityPool);
          const sumPct = (list, count) => {
            const slice = list.slice(0, count).filter((a) => a.pctOfSupply !== null);
            if (slice.length === 0) return null;
            return Number(slice.reduce((acc, a) => acc + a.pctOfSupply, 0).toFixed(4));
          };

          return {
            status: 'ok',
            mint: mintAddress,
            solanaSlot: slot,
            fetchedAtUtc,
            endpoint: `${endpoint}#getTokenLargestAccounts`,
            accounts,
            metrics: {
              rawTop1Pct: sumPct(accounts, 1),
              rawTop5Pct: sumPct(accounts, 5),
              rawTop10Pct: sumPct(accounts, 10),
              nonLpTop1Pct: sumPct(nonLpAccounts, 1),
              nonLpTop5Pct: sumPct(nonLpAccounts, 5),
              nonLpTop10Pct: sumPct(nonLpAccounts, 10),
              lpVaultsTagged: accounts.filter((a) => a.isLiquidityPool).length,
            },
          };
        } catch (err) {
          return {
            status: err.rateLimited || err.code === 429 ? 'rpc_rate_limited' : 'rpc_unavailable',
            mint: mintAddress,
            solanaSlot: null,
            fetchedAtUtc: new Date().toISOString(),
            endpoint: `${redactEndpoint(this.config.solanaRpcUrl)}#getTokenLargestAccounts`,
            rpcErrorCode: err.code ?? null,
            rpcErrorMessage: err.message || 'Solana RPC error',
            accounts: [],
            metrics: null,
          };
        }
      },
      { forceRefresh }
    );
  }
}
