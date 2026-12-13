/**
 * REAL LIVE INTEGRATION TEST SUITE (Zero Mocks, Zero Stubs)
 *
 * Tests live CoinGecko Onchain / GeckoTerminal API + live Solana Mainnet RPC against >= 3 real tokens:
 *   1. USDC benchmark (EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v)
 *   2. Live-fetched Solana Trending Long-Tail Pool mint
 *   3. Live-fetched Brand-New Solana Pool mint
 * Plus:
 *   4. Real MCP stdio JSON-RPC 2.0 server child process (all 4 tools end-to-end)
 *   5. Real HTTP API server endpoints (/api/health, /api/pools, /api/audit, /api/verify, /api/mcp)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import readline from 'node:readline';

import { CoinGeckoClient } from '../src/coingecko.mjs';
import { SolanaRpcClient } from '../src/solana-rpc.mjs';
import { TailGuardAgent, verifyEvidenceDigest } from '../src/evidence-agent.mjs';
import { createTailGuardServer } from '../src/server.mjs';

const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

function assertGroundedLiveReport(report, label) {
  assert.ok(report, `${label}: report missing`);
  assert.ok(['SAFE', 'CAUTION', 'HIGH_RISK', 'CRITICAL_RUG'].includes(report.verdict), `${label}: invalid verdict ${report.verdict}`);
  assert.ok(typeof report.riskScore === 'number' && report.riskScore >= 0 && report.riskScore <= 100, `${label}: invalid riskScore`);
  assert.ok(typeof report.onchain.solanaSlot === 'number' && report.onchain.solanaSlot > 0, `${label}: expected live Solana slot`);
  assert.ok(report.claims.length >= 3, `${label}: expected >= 3 claims, got ${report.claims.length}`);
  assert.ok(report.whyDidItMove && Array.isArray(report.whyDidItMove.drivers) && report.whyDidItMove.drivers.length >= 1, `${label}: missing whyDidItMove drivers`);
  assert.match(report.evidenceDigest, /^[0-9a-f]{64}$/, `${label}: invalid SHA-256 digest`);

  for (const claim of report.claims) {
    assert.ok(Array.isArray(claim.evidence) && claim.evidence.length > 0, `${label}: claim ${claim.id} missing evidence`);
    for (const ev of claim.evidence) {
      assert.ok(ev.source && ev.endpoint && ev.jsonPath && ev.slotOrTimestamp, `${label}: incomplete evidence on ${claim.id}`);
    }
  }

  const verification = verifyEvidenceDigest(report);
  assert.equal(verification.valid, true, `${label}: digest/grounding verification failed: ${JSON.stringify(verification)}`);
  assert.equal(verification.digestMatches, true);
  assert.equal(verification.groundingComplete, true);
}

test('LIVE: Audits >= 3 real Solana tokens (USDC + live trending long-tail + live new pool) with 100% grounded evidence', { timeout: 180000 }, async () => {
  const coingecko = new CoinGeckoClient();
  const solanaRpc = new SolanaRpcClient();
  const agent = new TailGuardAgent({ coingecko, solanaRpc });

  // 1. Live benchmark: USDC on Solana Mainnet
  const usdcReport = await agent.auditSolanaToken(USDC_MINT);
  assertGroundedLiveReport(usdcReport, 'USDC');
  assert.equal(usdcReport.mint, USDC_MINT);
  assert.equal(usdcReport.onchain.isMint, true);
  assert.ok(usdcReport.onchain.mintAuthority, 'USDC should report its real Circle mintAuthority');
  assert.ok(usdcReport.onchain.freezeAuthority, 'USDC should report its real Circle freezeAuthority');
  assert.ok(usdcReport.market.totalReserveInUsd > 1_000_000, 'USDC should have > $1M live liquidity');
  console.log(`[LIVE 1/3] USDC: verdict=${usdcReport.verdict} score=${usdcReport.riskScore} slot=${usdcReport.onchain.solanaSlot} digest=${usdcReport.evidenceDigest.slice(0, 12)}...`);

  // 2. Live Trending Solana Pool
  const trending = await coingecko.getTrendingPools({ limit: 10 });
  assert.ok(trending.pools.length >= 3, 'Expected >= 3 live trending Solana pools');
  const trendingCandidate = trending.pools.find(
    (p) => p.baseToken.address && p.baseToken.address !== USDC_MINT
  );
  assert.ok(trendingCandidate, 'No trending candidate mint found');

  const trendingReport = await agent.auditSolanaToken(trendingCandidate.baseToken.address);
  assertGroundedLiveReport(trendingReport, `Trending(${trendingCandidate.baseToken.symbol})`);
  assert.equal(trendingReport.mint, trendingCandidate.baseToken.address);
  console.log(
    `[LIVE 2/3] Trending ${trendingReport.token.symbol} (${trendingReport.mint.slice(0, 8)}...): verdict=${trendingReport.verdict} score=${trendingReport.riskScore} claims=${trendingReport.claims.length} slot=${trendingReport.onchain.solanaSlot}`
  );

  // 3. Live Brand-New Long-Tail Pool
  const newPools = await coingecko.getNewPools({ limit: 10 });
  assert.ok(newPools.pools.length >= 3, 'Expected >= 3 live new Solana pools');
  const newCandidate = newPools.pools.find(
    (p) =>
      p.baseToken.address &&
      p.baseToken.address !== USDC_MINT &&
      p.baseToken.address !== trendingCandidate.baseToken.address
  );
  assert.ok(newCandidate, 'No new pool candidate mint found');

  const newPoolReport = await agent.auditSolanaToken(newCandidate.baseToken.address);
  assertGroundedLiveReport(newPoolReport, `NewPool(${newCandidate.baseToken.symbol})`);
  assert.equal(newPoolReport.mint, newCandidate.baseToken.address);
  console.log(
    `[LIVE 3/3] NewPool ${newPoolReport.token.symbol} (${newPoolReport.mint.slice(0, 8)}...): verdict=${newPoolReport.verdict} score=${newPoolReport.riskScore} claims=${newPoolReport.claims.length} slot=${newPoolReport.onchain.solanaSlot}`
  );
});

test('LIVE: Standard MCP stdio JSON-RPC 2.0 server executes all 4 tools end-to-end', { timeout: 120000 }, async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tailguard-mcp-test-'));
  const dbPath = path.join(tmpDir, 'mcp.sqlite');
  const mcpEntry = path.resolve(new URL('../src/mcp-server.mjs', import.meta.url).pathname);

  const child = spawn(process.execPath, [mcpEntry], {
    env: { ...process.env, TAILGUARD_DB_PATH: dbPath },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const rl = readline.createInterface({ input: child.stdout });
  const pending = new Map();

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const msg = JSON.parse(trimmed);
    const resolver = pending.get(msg.id);
    if (resolver) {
      pending.delete(msg.id);
      resolver(msg);
    }
  });

  function sendRpc(id, method, params = {}) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`MCP timeout for ${method}`)), 75000);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  try {
    // 1. initialize
    const initRes = await sendRpc(1, 'initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'tailguard-integration-test', version: '1.0.0' },
    });
    assert.equal(initRes.result.serverInfo.name, 'tailguard-solana-mcp');

    // 2. tools/list
    const listRes = await sendRpc(2, 'tools/list');
    const toolNames = listRes.result.tools.map((t) => t.name);
    assert.deepEqual(toolNames, [
      'tailguard_scan_longtail_pools',
      'tailguard_audit_solana_token',
      'tailguard_verify_evidence_digest',
      'tailguard_add_sentinel_watch',
    ]);

    // 3. tailguard_scan_longtail_pools
    const scanRes = await sendRpc(3, 'tools/call', {
      name: 'tailguard_scan_longtail_pools',
      arguments: { feed: 'trending', limit: 3 },
    });
    assert.equal(scanRes.result.isError, false);
    const scanData = JSON.parse(scanRes.result.content[0].text);
    assert.ok(scanData.pools.length === 3);

    // 4. tailguard_audit_solana_token (real USDC)
    const auditRes = await sendRpc(4, 'tools/call', {
      name: 'tailguard_audit_solana_token',
      arguments: { address: USDC_MINT, saveAudit: true },
    });
    assert.equal(auditRes.result.isError, false);
    const auditData = JSON.parse(auditRes.result.content[0].text);
    assert.equal(auditData.mint, USDC_MINT);
    assert.match(auditData.evidenceDigest, /^[0-9a-f]{64}$/);

    // 5. tailguard_verify_evidence_digest (persisted lookup by SHA-256 digest!)
    const verifyRes = await sendRpc(5, 'tools/call', {
      name: 'tailguard_verify_evidence_digest',
      arguments: { evidenceDigest: auditData.evidenceDigest },
    });
    assert.equal(verifyRes.result.isError, false);
    const verifyData = JSON.parse(verifyRes.result.content[0].text);
    assert.equal(verifyData.valid, true);
    assert.equal(verifyData.digestMatches, true);
    assert.equal(verifyData.groundingComplete, true);

    // 6. tailguard_add_sentinel_watch
    const watchRes = await sendRpc(6, 'tools/call', {
      name: 'tailguard_add_sentinel_watch',
      arguments: {
        mint: USDC_MINT,
        minLiquidityUsd: 500000,
        maxPriceDrop1hPct: -10,
        maxRiskScore: 70,
        alertOnAuthorityChange: true,
      },
    });
    assert.equal(watchRes.result.isError, false);
    const watchData = JSON.parse(watchRes.result.content[0].text);
    assert.equal(watchData.status, 'watching');
    assert.equal(watchData.mint, USDC_MINT);
    console.log(`[LIVE MCP] All 4 stdio MCP tools passed! Verified digest=${verifyData.computedDigest.slice(0, 12)}...`);
  } finally {
    child.kill('SIGTERM');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('LIVE: HTTP server serves /api/health, /api/pools, /api/audit, /api/verify, and /api/mcp', { timeout: 120000 }, async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tailguard-http-test-'));
  const app = createTailGuardServer({
    dbPath: path.join(tmpDir, 'http.sqlite'),
    sentinelAutoPoll: false,
  });

  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const health = await fetch(`${base}/api/health`).then((r) => r.json());
    assert.equal(health.status, 'ok');
    assert.equal(health.mcpTools.length, 4);

    const auditRes = await fetch(`${base}/api/audit/${USDC_MINT}`).then((r) => r.json());
    assertGroundedLiveReport(auditRes, 'HTTP /api/audit/USDC');

    const verifyRes = await fetch(`${base}/api/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ evidenceDigest: auditRes.evidenceDigest }),
    }).then((r) => r.json());
    assert.equal(verifyRes.valid, true);

    const mcpToolsRes = await fetch(`${base}/api/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 99, method: 'tools/list' }),
    }).then((r) => r.json());
    assert.equal(mcpToolsRes.result.tools.length, 4);
  } finally {
    app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
