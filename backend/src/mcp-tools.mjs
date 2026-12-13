import { verifyEvidenceDigest } from './evidence-agent.mjs';
import { isValidSolanaAddress } from './solana-rpc.mjs';

export const MCP_PROTOCOL_VERSION = '2024-11-05';

export const MCP_TOOL_DEFINITIONS = [
  {
    name: 'tailguard_scan_longtail_pools',
    description:
      'Scan live Solana long-tail DEX pools from CoinGecko Onchain / GeckoTerminal (trending or newly launched pools) with real-time price changes, reserves, volume, and buy/sell transaction flow.',
    inputSchema: {
      type: 'object',
      properties: {
        feed: {
          type: 'string',
          enum: ['trending', 'new'],
          description: 'Which live Solana pool feed to scan ("trending" or "new"). Defaults to "trending".',
        },
        duration: {
          type: 'string',
          enum: ['5m', '1h', '6h', '24h'],
          description: 'Trending window when feed="trending". Defaults to "24h".',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 20,
          description: 'Maximum number of pools to return (1-20). Defaults to 10.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'tailguard_audit_solana_token',
    description:
      'Run a zero-hallucination dual-source audit on any Solana SPL/Token-2022 mint or DEX pool address. Combines live Solana Mainnet RPC (mintAuthority, freezeAuthority, Token-2022 extensions, largest accounts, slot) with CoinGecko Onchain market & holder data. Every risk claim carries exact endpoint + JSONPath + raw value + SHA-256 evidenceDigest.',
    inputSchema: {
      type: 'object',
      required: ['address'],
      properties: {
        address: {
          type: 'string',
          description: 'Solana Base58 token mint address or DEX pool address.',
        },
        forceRefresh: {
          type: 'boolean',
          description: 'Bypass TTL cache and fetch fresh upstream data. Defaults to false.',
        },
        saveAudit: {
          type: 'boolean',
          description: 'Persist audit snapshot in local SQLite store for digest verification. Defaults to true.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'tailguard_verify_evidence_digest',
    description:
      'Cryptographically verify a TailGuard audit report SHA-256 evidenceDigest and confirm 100% of claims and movement drivers carry valid non-empty source evidence citations. Accepts either a full report object or a persisted evidenceDigest / auditId.',
    inputSchema: {
      type: 'object',
      properties: {
        report: {
          type: 'object',
          description: 'Full TailGuard audit report object to verify directly.',
        },
        evidenceDigest: {
          type: 'string',
          description: 'SHA-256 hex digest of a previously saved audit report to fetch and re-verify.',
        },
        auditId: {
          type: 'integer',
          description: 'Numeric audit ID from SQLite audit_history to fetch and re-verify.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'tailguard_add_sentinel_watch',
    description:
      'Add a Solana token mint to the persistent SQLite Sentinel Watchlist with configurable liquidity floor, 1h drawdown, risk score ceiling, and on-chain authority mutation rules. Immediately runs a live baseline audit and evaluates rules.',
    inputSchema: {
      type: 'object',
      required: ['mint'],
      properties: {
        mint: {
          type: 'string',
          description: 'Solana Base58 SPL / Token-2022 mint address (or pool address resolved to its base mint).',
        },
        minLiquidityUsd: {
          type: 'number',
          description: 'Trigger LIQUIDITY_BREACH alert if pool reserve drops below this USD threshold. Defaults to 15000.',
        },
        maxPriceDrop1hPct: {
          type: 'number',
          description: 'Trigger PRICE_DUMP_1H alert if 1h price change is <= this percentage (e.g. -20). Defaults to -20.',
        },
        maxRiskScore: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          description: 'Trigger RISK_SCORE_BREACH alert if composite risk score reaches this threshold. Defaults to 65.',
        },
        alertOnAuthorityChange: {
          type: 'boolean',
          description: 'Trigger CRITICAL alert if mintAuthority or freezeAuthority mutates on-chain. Defaults to true.',
        },
      },
      additionalProperties: false,
    },
  },
];

export function createMcpToolExecutor({ coingecko, agent, store }) {
  async function executeTool(name, args = {}) {
    switch (name) {
      case 'tailguard_scan_longtail_pools': {
        const feed = args.feed === 'new' ? 'new' : 'trending';
        const limit = Math.max(1, Math.min(20, Number(args.limit) || 10));
        const duration = ['5m', '1h', '6h', '24h'].includes(args.duration) ? args.duration : '24h';
        const data =
          feed === 'new'
            ? await coingecko.getNewPools({ limit })
            : await coingecko.getTrendingPools({ duration, limit });

        return {
          feed: data.feed,
          mode: data.mode,
          endpoint: data.endpoint,
          fetchedAtUtc: data.fetchedAtUtc,
          count: data.pools.length,
          pools: data.pools.map((p) => ({
            name: p.name,
            poolAddress: p.poolAddress,
            baseMint: p.baseToken.address,
            baseSymbol: p.baseToken.symbol,
            dexName: p.dexName,
            priceUsd: p.baseTokenPriceUsd,
            reserveInUsd: p.reserveInUsd,
            fdvUsd: p.fdvUsd,
            volume24hUsd: p.volumeUsd?.h24 ?? null,
            priceChangePct: p.priceChangePct,
            transactions1h: p.transactions?.h1 ?? null,
            poolCreatedAt: p.poolCreatedAt,
            coingeckoCoinId: p.baseToken.coingeckoCoinId,
          })),
        };
      }

      case 'tailguard_audit_solana_token': {
        const address = String(args.address || '').trim();
        if (!isValidSolanaAddress(address)) {
          throw new Error('Invalid parameter "address": must be a valid Solana Base58 mint or pool address.');
        }
        const report = await agent.auditSolanaToken(address, {
          forceRefresh: Boolean(args.forceRefresh),
        });
        let auditId = null;
        if (args.saveAudit !== false && store) {
          auditId = store.saveAudit(report);
        }
        return {
          auditId,
          ...report,
        };
      }

      case 'tailguard_verify_evidence_digest': {
        let targetReport = args.report || null;
        let lookupSource = 'inline_report';

        if (!targetReport && args.evidenceDigest && store) {
          const found = store.getAuditByDigest(args.evidenceDigest);
          if (!found) {
            return {
              valid: false,
              error: `No saved audit found matching evidenceDigest=${args.evidenceDigest}`,
            };
          }
          targetReport = found.report;
          lookupSource = `sqlite:audit_id:${found.auditId}`;
        } else if (!targetReport && args.auditId && store) {
          const found = store.getAuditById(args.auditId);
          if (!found) {
            return {
              valid: false,
              error: `No saved audit found with auditId=${args.auditId}`,
            };
          }
          targetReport = found.report;
          lookupSource = `sqlite:audit_id:${found.auditId}`;
        }

        if (!targetReport) {
          throw new Error('Provide one of: "report", "evidenceDigest", or "auditId".');
        }

        const verification = verifyEvidenceDigest(targetReport);
        return {
          lookupSource,
          mint: targetReport.mint || null,
          verdict: targetReport.verdict || null,
          riskScore: targetReport.riskScore ?? null,
          solanaSlot: targetReport.onchain?.solanaSlot ?? null,
          ...verification,
        };
      }

      case 'tailguard_add_sentinel_watch': {
        const rawAddress = String(args.mint || '').trim();
        if (!isValidSolanaAddress(rawAddress)) {
          throw new Error('Invalid parameter "mint": must be a valid Solana Base58 address.');
        }
        if (!store) {
          throw new Error('Sentinel SQLite store is not initialized.');
        }
        const baselineReport = await agent.auditSolanaToken(rawAddress, { forceRefresh: false });
        const auditId = store.saveAudit(baselineReport);
        const { watch, newAlerts } = store.upsertWatch(
          {
            mint: baselineReport.mint,
            minLiquidityUsd: args.minLiquidityUsd,
            maxPriceDrop1hPct: args.maxPriceDrop1hPct,
            maxRiskScore: args.maxRiskScore,
            alertOnAuthorityChange: args.alertOnAuthorityChange,
          },
          baselineReport
        );

        return {
          status: 'watching',
          auditId,
          mint: baselineReport.mint,
          symbol: baselineReport.token?.symbol,
          verdict: baselineReport.verdict,
          riskScore: baselineReport.riskScore,
          evidenceDigest: baselineReport.evidenceDigest,
          watch: {
            id: watch.id,
            mint: watch.mint,
            minLiquidityUsd: watch.min_liquidity_usd,
            maxPriceDrop1hPct: watch.max_price_drop_1h_pct,
            maxRiskScore: watch.max_risk_score,
            alertOnAuthorityChange: Boolean(watch.alert_on_authority_change),
          },
          immediateAlertsTriggered: newAlerts.length,
          alerts: newAlerts,
        };
      }

      default:
        throw new Error(`Unknown MCP tool: ${name}`);
    }
  }

  async function handleJsonRpc(message) {
    const id = message?.id ?? null;
    const method = message?.method;
    const params = message?.params || {};

    if (!message || message.jsonrpc !== '2.0' || !method) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' },
      };
    }

    // Notifications require no response
    if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
      return null;
    }

    try {
      if (method === 'initialize') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: params.protocolVersion || MCP_PROTOCOL_VERSION,
            capabilities: {
              tools: { listChanged: false },
            },
            serverInfo: {
              name: 'tailguard-solana-mcp',
              version: '1.0.0',
            },
          },
        };
      }

      if (method === 'ping') {
        return { jsonrpc: '2.0', id, result: {} };
      }

      if (method === 'tools/list') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            tools: MCP_TOOL_DEFINITIONS,
          },
        };
      }

      if (method === 'tools/call') {
        const toolName = params.name;
        const toolArgs = params.arguments || {};
        if (!toolName || !MCP_TOOL_DEFINITIONS.some((t) => t.name === toolName)) {
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: `Unknown tool: ${toolName}` },
          };
        }
        try {
          const data = await executeTool(toolName, toolArgs);
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify(data, null, 2),
                },
              ],
              structuredContent: data,
              isError: false,
            },
          };
        } catch (toolErr) {
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({ error: toolErr.message }, null, 2),
                },
              ],
              isError: true,
            },
          };
        }
      }

      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: err.message || 'Internal MCP server error' },
      };
    }
  }

  return {
    tools: MCP_TOOL_DEFINITIONS,
    executeTool,
    handleJsonRpc,
  };
}
