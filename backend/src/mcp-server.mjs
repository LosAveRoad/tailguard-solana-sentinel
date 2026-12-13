#!/usr/bin/env node
/**
 * TailGuard Standard Model Context Protocol (MCP) Server (stdio JSON-RPC 2.0).
 *
 * Compatible with Claude Desktop, Cursor, Antigravity, and any MCP client.
 * Supports both newline-delimited JSON-RPC frames (MCP 2024-11-05+) and Content-Length framed messages.
 *
 * Exposes 4 grounded tools:
 *   1. tailguard_scan_longtail_pools
 *   2. tailguard_audit_solana_token
 *   3. tailguard_verify_evidence_digest
 *   4. tailguard_add_sentinel_watch
 */

import readline from 'node:readline';
import { getConfig } from './config.mjs';
import { CoinGeckoClient } from './coingecko.mjs';
import { SolanaRpcClient } from './solana-rpc.mjs';
import { TailGuardAgent } from './evidence-agent.mjs';
import { SentinelStore } from './sentinel-db.mjs';
import { createMcpToolExecutor } from './mcp-tools.mjs';

const config = getConfig();
const coingecko = new CoinGeckoClient(config);
const solanaRpc = new SolanaRpcClient(config);
const agent = new TailGuardAgent({ coingecko, solanaRpc });
const store = new SentinelStore(config.dbPath);
const mcp = createMcpToolExecutor({ coingecko, agent, store });

function writeResponse(obj) {
  if (!obj) return;
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  // Ignore Content-Length header lines if an LSP-style client wraps frames
  if (/^content-length:/i.test(trimmed) || /^content-type:/i.test(trimmed)) return;

  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    writeResponse({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'Parse error: invalid JSON' },
    });
    return;
  }

  const response = await mcp.handleJsonRpc(msg);
  if (response) {
    writeResponse(response);
  }
});

rl.on('close', () => {
  try {
    store.close();
  } catch {
    // ignore
  }
  process.exit(0);
});

process.on('SIGINT', () => {
  try {
    store.close();
  } catch {
    // ignore
  }
  process.exit(0);
});
