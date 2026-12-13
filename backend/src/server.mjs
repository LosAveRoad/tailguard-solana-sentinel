import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { getConfig } from './config.mjs';
import { CoinGeckoClient } from './coingecko.mjs';
import { SolanaRpcClient, isValidSolanaAddress } from './solana-rpc.mjs';
import { TailGuardAgent, verifyEvidenceDigest } from './evidence-agent.mjs';
import { SentinelStore, SentinelRunner } from './sentinel-db.mjs';
import { createMcpToolExecutor } from './mcp-tools.mjs';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = 1024 * 512) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error('Request payload too large');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('Invalid JSON request body');
    err.status = 400;
    throw err;
  }
}

function serveStatic(req, res, webDistDir, pathname) {
  if (!fs.existsSync(webDistDir)) {
    return sendJson(res, 404, { error: 'Frontend bundle not built yet' });
  }

  let cleanPath = pathname === '/' ? '/index.html' : pathname;
  try {
    cleanPath = decodeURIComponent(cleanPath);
  } catch {
    return sendJson(res, 400, { error: 'Invalid URL path' });
  }

  const resolved = path.resolve(webDistDir, `.${cleanPath}`);
  if (!resolved.startsWith(webDistDir)) {
    return sendJson(res, 403, { error: 'Forbidden' });
  }

  let targetFile = resolved;
  if (!fs.existsSync(targetFile) || fs.statSync(targetFile).isDirectory()) {
    targetFile = path.join(webDistDir, 'index.html');
  }

  if (!fs.existsSync(targetFile)) {
    return sendJson(res, 404, { error: 'Not Found' });
  }

  const ext = path.extname(targetFile).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl =
    ext === '.html' ? 'no-cache' : pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600';

  const stat = fs.statSync(targetFile);
  const range = req.headers.range;
  if (range && ext === '.mp4') {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (m) {
      const start = m[1] ? Number.parseInt(m[1], 10) : 0;
      const end = m[2] ? Math.min(Number.parseInt(m[2], 10), stat.size - 1) : stat.size - 1;
      if (start <= end && start < stat.size) {
        res.writeHead(206, {
          'Content-Type': contentType,
          'Content-Range': `bytes ${start}-${end}/${stat.size}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': end - start + 1,
          'Cache-Control': cacheControl,
        });
        if (req.method === 'HEAD') { res.end(); return; }
        fs.createReadStream(targetFile, { start, end }).pipe(res);
        return;
      }
    }
  }

  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': cacheControl,
  });
  if (req.method === 'HEAD') { res.end(); return; }
  fs.createReadStream(targetFile).pipe(res);
}

export function createTailGuardServer(overrides = {}) {
  const config = { ...getConfig(), ...overrides };
  const coingecko = new CoinGeckoClient(config);
  const solanaRpc = new SolanaRpcClient(config);
  const agent = new TailGuardAgent({ coingecko, solanaRpc });
  const store = new SentinelStore(config.dbPath);
  const sentinelRunner = new SentinelRunner({
    store,
    agent,
    intervalMs: config.sentinelPollIntervalMs,
  });
  const mcp = createMcpToolExecutor({ coingecko, agent, store });
  const startedAtUtc = new Date().toISOString();

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        });
        res.end();
        return;
      }

      const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
      const pathname = url.pathname;

      // Health & runtime diagnostics
      if ((req.method === 'GET' || req.method === 'HEAD') && pathname === '/api/health') {
        if (req.method === 'HEAD') {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end();
          return;
        }
        return sendJson(res, 200, {
          status: 'ok',
          service: 'tailguard-solana-sentinel',
          version: '1.0.0',
          startedAtUtc,
          nowUtc: new Date().toISOString(),
          coingecko: coingecko.getModeInfo(),
          solanaRpc: solanaRpc.getEndpointInfo(),
          sentinel: {
            autoPoll: config.sentinelAutoPoll,
            pollIntervalMs: config.sentinelPollIntervalMs,
            lastRunAtUtc: sentinelRunner.lastRunAtUtc,
            ...store.getStats(),
          },
          mcpTools: mcp.tools.map((t) => t.name),
        });
      }

      // Live Solana Long-Tail Pools Radar
      if (req.method === 'GET' && pathname === '/api/pools') {
        const feed = url.searchParams.get('feed') === 'new' ? 'new' : 'trending';
        const duration = url.searchParams.get('duration') || '24h';
        const limit = Number(url.searchParams.get('limit') || 20);
        const page = Number(url.searchParams.get('page') || 1);
        const forceRefresh = url.searchParams.get('refresh') === '1';

        const data =
          feed === 'new'
            ? await coingecko.getNewPools({ page, limit, forceRefresh })
            : await coingecko.getTrendingPools({ page, duration, limit, forceRefresh });

        return sendJson(res, 200, data);
      }

      // Grounded Dual-Source Audit (GET /api/audit/:address)
      if (req.method === 'GET' && pathname.startsWith('/api/audit/')) {
        const address = decodeURIComponent(pathname.slice('/api/audit/'.length)).trim();
        const forceRefresh = url.searchParams.get('refresh') === '1';
        const report = await agent.auditSolanaToken(address, { forceRefresh });
        const auditId = store.saveAudit(report);
        return sendJson(res, 200, { auditId, ...report });
      }

      // Grounded Dual-Source Audit (POST /api/audit)
      if (req.method === 'POST' && pathname === '/api/audit') {
        const body = await readJsonBody(req);
        const address = String(body.address || '').trim();
        const report = await agent.auditSolanaToken(address, {
          forceRefresh: Boolean(body.forceRefresh),
        });
        const auditId = store.saveAudit(report);
        return sendJson(res, 200, { auditId, ...report });
      }

      // Verify SHA-256 Evidence Digest
      if (req.method === 'POST' && pathname === '/api/verify') {
        const body = await readJsonBody(req);
        let report = body.report || null;
        let lookupSource = 'inline_report';

        if (!report && body.evidenceDigest) {
          const saved = store.getAuditByDigest(body.evidenceDigest);
          if (!saved) {
            return sendJson(res, 404, {
              valid: false,
              error: `Audit not found for evidenceDigest=${body.evidenceDigest}`,
            });
          }
          report = saved.report;
          lookupSource = `sqlite:audit_id:${saved.auditId}`;
        } else if (!report && body.auditId) {
          const saved = store.getAuditById(body.auditId);
          if (!saved) {
            return sendJson(res, 404, { valid: false, error: `Audit not found for auditId=${body.auditId}` });
          }
          report = saved.report;
          lookupSource = `sqlite:audit_id:${saved.auditId}`;
        }

        if (!report) {
          return sendJson(res, 400, { valid: false, error: 'Provide report, evidenceDigest, or auditId' });
        }

        const verification = verifyEvidenceDigest(report);
        return sendJson(res, 200, {
          lookupSource,
          mint: report.mint || null,
          verdict: report.verdict || null,
          riskScore: report.riskScore ?? null,
          ...verification,
        });
      }

      // Audit History
      if (req.method === 'GET' && pathname === '/api/audits') {
        const limit = Number(url.searchParams.get('limit') || 15);
        return sendJson(res, 200, { audits: store.listRecentAudits(limit) });
      }

      if (req.method === 'GET' && pathname.startsWith('/api/audits/')) {
        const digest = decodeURIComponent(pathname.slice('/api/audits/'.length)).trim();
        const saved = store.getAuditByDigest(digest);
        if (!saved) return sendJson(res, 404, { error: 'Audit digest not found' });
        return sendJson(res, 200, saved);
      }

      // Sentinel Watchlist CRUD + Manual Poll + Alerts
      if (req.method === 'GET' && pathname === '/api/sentinel/watchlist') {
        return sendJson(res, 200, {
          watchlist: store.listWatchlist(),
          stats: store.getStats(),
          lastRunAtUtc: sentinelRunner.lastRunAtUtc,
        });
      }

      if (req.method === 'POST' && pathname === '/api/sentinel/watchlist') {
        const body = await readJsonBody(req);
        const inputAddr = String(body.mint || body.address || '').trim();
        if (!isValidSolanaAddress(inputAddr)) {
          return sendJson(res, 400, { error: 'Invalid Solana Base58 mint or pool address' });
        }
        const baselineReport = await agent.auditSolanaToken(inputAddr, { forceRefresh: false });
        const auditId = store.saveAudit(baselineReport);
        const { watch, newAlerts } = store.upsertWatch(
          {
            mint: baselineReport.mint,
            minLiquidityUsd: body.minLiquidityUsd,
            maxPriceDrop1hPct: body.maxPriceDrop1hPct,
            maxRiskScore: body.maxRiskScore,
            alertOnAuthorityChange: body.alertOnAuthorityChange,
          },
          baselineReport
        );
        return sendJson(res, 201, {
          status: 'watching',
          auditId,
          watch,
          baselineReport: {
            mint: baselineReport.mint,
            symbol: baselineReport.token?.symbol,
            verdict: baselineReport.verdict,
            riskScore: baselineReport.riskScore,
            evidenceDigest: baselineReport.evidenceDigest,
          },
          newAlerts,
        });
      }

      if (req.method === 'DELETE' && pathname.startsWith('/api/sentinel/watchlist/')) {
        const mint = decodeURIComponent(pathname.slice('/api/sentinel/watchlist/'.length)).trim();
        const removed = store.removeWatch(mint);
        return sendJson(res, removed ? 200 : 404, { removed, mint });
      }

      if (req.method === 'POST' && pathname === '/api/sentinel/poll') {
        const body = await readJsonBody(req);
        const summary = await sentinelRunner.pollOnce({
          targetMint: body.mint || null,
          forceRefresh: body.forceRefresh !== false,
        });
        return sendJson(res, 200, summary);
      }

      if (req.method === 'GET' && pathname === '/api/sentinel/alerts') {
        const limit = Number(url.searchParams.get('limit') || 30);
        return sendJson(res, 200, { alerts: store.listAlerts(limit) });
      }

      if (req.method === 'POST' && /^\/api\/sentinel\/alerts\/\d+\/ack$/.test(pathname)) {
        const alertId = Number(pathname.split('/')[4]);
        const updated = store.acknowledgeAlert(alertId);
        return sendJson(res, updated ? 200 : 404, { acknowledged: updated, alertId });
      }

      // MCP HTTP Discovery & JSON-RPC 2.0 Execution Endpoint
      if (req.method === 'GET' && pathname === '/api/mcp/tools') {
        return sendJson(res, 200, {
          server: { name: 'tailguard-solana-mcp', version: '1.0.0' },
          transports: {
            stdio: {
              command: 'node',
              args: [path.join(config.backendDir, 'src', 'mcp-server.mjs')],
            },
            httpJsonRpc: '/api/mcp',
          },
          tools: mcp.tools,
        });
      }

      if (req.method === 'POST' && pathname === '/api/mcp') {
        const body = await readJsonBody(req);
        const rpcResponse = await mcp.handleJsonRpc(body);
        if (!rpcResponse) {
          res.writeHead(204);
          res.end();
          return;
        }
        return sendJson(res, 200, rpcResponse);
      }

      // Static frontend SPA fallback
      if ((req.method === 'GET' || req.method === 'HEAD') && !pathname.startsWith('/api/')) {
        return serveStatic(req, res, config.webDistDir, pathname);
      }

      return sendJson(res, 404, { error: `Route not found: ${req.method} ${pathname}` });
    } catch (err) {
      const status = err.status && Number.isInteger(err.status) ? err.status : 500;
      return sendJson(res, status, {
        error: err.message || 'Internal server error',
        code: err.code || undefined,
      });
    }
  });

  if (config.sentinelAutoPoll) {
    sentinelRunner.start();
  }

  return {
    server,
    config,
    coingecko,
    solanaRpc,
    agent,
    store,
    sentinelRunner,
    mcp,
    close() {
      sentinelRunner.stop();
      server.close();
      store.close();
    },
  };
}

// Start standalone server when executed directly
const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isDirectRun) {
  const app = createTailGuardServer();
  app.server.listen(app.config.port, app.config.host, () => {
    console.log(
      `[TailGuard] Listening on http://${app.config.host}:${app.config.port} | CoinGecko mode=${app.config.dataSourceMode} | Solana RPC=${app.solanaRpc.getEndpointInfo().primary}`
    );
    // Warm up live trending pools cache gently on boot for instant initial render
    setTimeout(async () => {
      try {
        const trending = await app.coingecko.getTrendingPools({ limit: 12 });
        if (trending.pools?.[0]?.baseToken?.address) {
          const firstAudit = await app.agent.auditSolanaToken(trending.pools[0].baseToken.address);
          app.store.saveAudit(firstAudit);
        }
      } catch {
        // Non-fatal warm-up
      }
    }, 400);
  });

  const shutdown = () => {
    app.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
