import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Pure deterministic rule evaluator comparing a fresh grounded audit report
 * against a Sentinel watchlist entry's configured thresholds & prior authority state.
 */
export function evaluateSentinelRules(watch, report) {
  const triggered = [];
  const mint = report.mint;
  const symbol = report.token?.symbol || watch.symbol || mint.slice(0, 6);

  const reserve = report.market?.reserveInUsd ?? null;
  const h1Change = report.market?.priceChangePct?.h1 ?? null;
  const riskScore = report.riskScore;
  const currMintAuth = report.onchain?.mintAuthority ?? null;
  const currFreezeAuth = report.onchain?.freezeAuthority ?? null;

  const findEvidenceByCategory = (cat) =>
    report.claims.filter((c) => c.category === cat).flatMap((c) => c.evidence);

  // 1. Liquidity threshold breach
  if (
    watch.min_liquidity_usd !== null &&
    watch.min_liquidity_usd !== undefined &&
    reserve !== null &&
    reserve < Number(watch.min_liquidity_usd)
  ) {
    const liqEv = findEvidenceByCategory('liquidity');
    triggered.push({
      ruleType: 'LIQUIDITY_BREACH',
      severity: reserve < Number(watch.min_liquidity_usd) * 0.5 ? 'CRITICAL' : 'HIGH',
      summary: `${symbol} pool liquidity ($${reserve.toFixed(2)}) dropped below sentinel floor ($${Number(watch.min_liquidity_usd).toFixed(0)}).`,
      evidence:
        liqEv.length > 0
          ? liqEv
          : [
              {
                id: 'sentinel_ev_liq',
                source: 'coingecko_onchain',
                endpoint: report.rawAnchors?.coingeckoTokenEndpoint || 'coingecko_onchain',
                jsonPath: '$.included[0].attributes.reserve_in_usd',
                observedValue: reserve,
                threshold: `>= $${watch.min_liquidity_usd}`,
                slotOrTimestamp: report.rawAnchors?.coingeckoTokenFetchedAtUtc || report.generatedAtUtc,
              },
            ],
      actionDraft: {
        policy: 'EMERGENCY_LP_EXIT_CHECK',
        recommendedAction: 'Halt further buys and review exit slippage immediately; liquidity floor breached.',
        observedLiquidityUsd: reserve,
        configuredFloorUsd: Number(watch.min_liquidity_usd),
      },
    });
  }

  // 2. Acute 1h price dump breach
  if (
    watch.max_price_drop_1h_pct !== null &&
    watch.max_price_drop_1h_pct !== undefined &&
    h1Change !== null &&
    h1Change <= Number(watch.max_price_drop_1h_pct)
  ) {
    const priceEv = report.whyDidItMove?.drivers?.find((d) => d.id === 'wdm_price_trajectory')?.evidence || [];
    triggered.push({
      ruleType: 'PRICE_DUMP_1H',
      severity: h1Change <= Number(watch.max_price_drop_1h_pct) * 1.5 ? 'CRITICAL' : 'HIGH',
      summary: `${symbol} fell ${h1Change.toFixed(2)}% in 1h, breaching sentinel drawdown threshold (${Number(watch.max_price_drop_1h_pct)}%).`,
      evidence:
        priceEv.length > 0
          ? priceEv
          : [
              {
                id: 'sentinel_ev_price',
                source: 'coingecko_onchain',
                endpoint: report.rawAnchors?.coingeckoTokenEndpoint || 'coingecko_onchain',
                jsonPath: '$.included[0].attributes.price_change_percentage.h1',
                observedValue: h1Change,
                threshold: `> ${watch.max_price_drop_1h_pct}%`,
                slotOrTimestamp: report.rawAnchors?.coingeckoTokenFetchedAtUtc || report.generatedAtUtc,
              },
            ],
      actionDraft: {
        policy: 'DRAWDOWN_CIRCUIT_BREAKER',
        recommendedAction: 'Pause DCA/bots and inspect order-flow sell dominance before adding risk.',
        observed1hChangePct: h1Change,
        configuredThresholdPct: Number(watch.max_price_drop_1h_pct),
      },
    });
  }

  // 3. Risk score breach
  if (
    watch.max_risk_score !== null &&
    watch.max_risk_score !== undefined &&
    riskScore >= Number(watch.max_risk_score)
  ) {
    const highClaims = report.claims.filter((c) => ['CRITICAL', 'HIGH'].includes(c.severity));
    const scoreEv = (highClaims.length > 0 ? highClaims : report.claims).flatMap((c) => c.evidence).slice(0, 4);
    triggered.push({
      ruleType: 'RISK_SCORE_BREACH',
      severity: riskScore >= 75 ? 'CRITICAL' : 'HIGH',
      summary: `${symbol} risk score reached ${riskScore}/100 (${report.verdict}), exceeding sentinel ceiling (${watch.max_risk_score}).`,
      evidence: scoreEv,
      actionDraft: report.actionDraft,
    });
  }

  // 4. On-chain authority mutation compared to previously checked state
  if (watch.alert_on_authority_change && watch.last_checked_at) {
    const prevMintAuth = watch.last_mint_authority || null;
    const prevFreezeAuth = watch.last_freeze_authority || null;
    if (prevMintAuth !== currMintAuth || prevFreezeAuth !== currFreezeAuth) {
      const authEv = findEvidenceByCategory('authority');
      triggered.push({
        ruleType: 'AUTHORITY_MUTATION',
        severity: 'CRITICAL',
        summary: `${symbol} on-chain authority changed at slot ${report.onchain?.solanaSlot ?? 'unknown'} (mintAuthority: ${prevMintAuth ?? 'null'} -> ${currMintAuth ?? 'null'}, freezeAuthority: ${prevFreezeAuth ?? 'null'} -> ${currFreezeAuth ?? 'null'}).`,
        evidence: authEv,
        actionDraft: {
          policy: 'IMMEDIATE_AUTHORITY_QUARANTINE',
          recommendedAction: 'Quarantine token immediately; mint or freeze authority mutated on Solana mainnet.',
          previousAuthorities: { mintAuthority: prevMintAuth, freezeAuthority: prevFreezeAuth },
          currentAuthorities: { mintAuthority: currMintAuth, freezeAuthority: currFreezeAuth },
        },
      });
    }
  }

  return triggered;
}

export class SentinelStore {
  constructor(dbPath) {
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
    this.dbPath = dbPath;
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this._migrate();
  }

  _migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS watchlist (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        mint TEXT UNIQUE NOT NULL,
        symbol TEXT,
        name TEXT,
        pool_address TEXT,
        min_liquidity_usd REAL DEFAULT 15000,
        max_price_drop_1h_pct REAL DEFAULT -20,
        max_risk_score INTEGER DEFAULT 65,
        alert_on_authority_change INTEGER DEFAULT 1,
        last_mint_authority TEXT,
        last_freeze_authority TEXT,
        last_risk_score INTEGER,
        last_verdict TEXT,
        last_liquidity_usd REAL,
        last_price_usd REAL,
        last_evidence_digest TEXT,
        last_checked_at TEXT,
        created_at TEXT NOT NULL,
        active INTEGER DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS audit_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        mint TEXT NOT NULL,
        symbol TEXT,
        name TEXT,
        verdict TEXT NOT NULL,
        risk_score INTEGER NOT NULL,
        evidence_digest TEXT NOT NULL,
        solana_slot INTEGER,
        report_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_audit_digest ON audit_history(evidence_digest);
      CREATE INDEX IF NOT EXISTS idx_audit_mint ON audit_history(mint, created_at DESC);

      CREATE TABLE IF NOT EXISTS sentinel_alerts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        watchlist_id INTEGER,
        mint TEXT NOT NULL,
        symbol TEXT,
        rule_type TEXT NOT NULL,
        severity TEXT NOT NULL,
        summary TEXT NOT NULL,
        evidence_json TEXT NOT NULL,
        evidence_digest TEXT NOT NULL,
        action_draft_json TEXT NOT NULL,
        acknowledged INTEGER DEFAULT 0,
        created_at TEXT NOT NULL,
        FOREIGN KEY (watchlist_id) REFERENCES watchlist(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_alerts_created ON sentinel_alerts(created_at DESC);
    `);
  }

  saveAudit(report) {
    const stmt = this.db.prepare(`
      INSERT INTO audit_history (mint, symbol, name, verdict, risk_score, evidence_digest, solana_slot, report_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      report.mint,
      report.token?.symbol || null,
      report.token?.name || null,
      report.verdict,
      report.riskScore,
      report.evidenceDigest,
      report.onchain?.solanaSlot ?? null,
      JSON.stringify(report),
      report.generatedAtUtc || new Date().toISOString()
    );
    return Number(info.lastInsertRowid);
  }

  getAuditByDigest(digest) {
    const row = this.db
      .prepare('SELECT id, report_json, created_at FROM audit_history WHERE evidence_digest = ? ORDER BY id DESC LIMIT 1')
      .get(String(digest || '').trim());
    if (!row) return null;
    return {
      auditId: row.id,
      createdAt: row.created_at,
      report: JSON.parse(row.report_json),
    };
  }

  getAuditById(id) {
    const row = this.db
      .prepare('SELECT id, report_json, created_at FROM audit_history WHERE id = ?')
      .get(Number(id));
    if (!row) return null;
    return {
      auditId: row.id,
      createdAt: row.created_at,
      report: JSON.parse(row.report_json),
    };
  }

  listRecentAudits(limit = 20) {
    const safeLimit = Math.max(1, Math.min(50, Number(limit) || 20));
    return this.db
      .prepare(`
        SELECT id, mint, symbol, name, verdict, risk_score, evidence_digest, solana_slot, created_at
        FROM audit_history
        ORDER BY id DESC
        LIMIT ?
      `)
      .all(safeLimit);
  }

  upsertWatch(input, baselineReport = null) {
    const now = new Date().toISOString();
    const mint = String(input.mint).trim();
    const minLiquidityUsd =
      input.minLiquidityUsd !== undefined && input.minLiquidityUsd !== null
        ? Number(input.minLiquidityUsd)
        : 15000;
    const maxPriceDrop1hPct =
      input.maxPriceDrop1hPct !== undefined && input.maxPriceDrop1hPct !== null
        ? Number(input.maxPriceDrop1hPct)
        : -20;
    const maxRiskScore =
      input.maxRiskScore !== undefined && input.maxRiskScore !== null
        ? Number(input.maxRiskScore)
        : 65;
    const alertOnAuthorityChange = input.alertOnAuthorityChange === false ? 0 : 1;

    const existing = this.db.prepare('SELECT * FROM watchlist WHERE mint = ?').get(mint);

    if (existing) {
      this.db
        .prepare(`
          UPDATE watchlist SET
            symbol = COALESCE(?, symbol),
            name = COALESCE(?, name),
            pool_address = COALESCE(?, pool_address),
            min_liquidity_usd = ?,
            max_price_drop_1h_pct = ?,
            max_risk_score = ?,
            alert_on_authority_change = ?,
            active = 1
          WHERE mint = ?
        `)
        .run(
          baselineReport?.token?.symbol ?? input.symbol ?? null,
          baselineReport?.token?.name ?? input.name ?? null,
          baselineReport?.poolAddress ?? input.poolAddress ?? null,
          minLiquidityUsd,
          maxPriceDrop1hPct,
          maxRiskScore,
          alertOnAuthorityChange,
          mint
        );
    } else {
      this.db
        .prepare(`
          INSERT INTO watchlist (
            mint, symbol, name, pool_address,
            min_liquidity_usd, max_price_drop_1h_pct, max_risk_score, alert_on_authority_change,
            created_at, active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
        `)
        .run(
          mint,
          baselineReport?.token?.symbol ?? input.symbol ?? null,
          baselineReport?.token?.name ?? input.name ?? null,
          baselineReport?.poolAddress ?? input.poolAddress ?? null,
          minLiquidityUsd,
          maxPriceDrop1hPct,
          maxRiskScore,
          alertOnAuthorityChange,
          now
        );
    }

    const watch = this.db.prepare('SELECT * FROM watchlist WHERE mint = ?').get(mint);
    let newAlerts = [];

    if (baselineReport) {
      newAlerts = this.recordCheckResult(watch, baselineReport);
    }

    return {
      watch: this.db.prepare('SELECT * FROM watchlist WHERE mint = ?').get(mint),
      newAlerts,
    };
  }

  recordCheckResult(watch, report) {
    const triggered = evaluateSentinelRules(watch, report);
    const createdAlerts = [];
    const now = new Date().toISOString();

    for (const alert of triggered) {
      // Avoid inserting identical unacknowledged alert for the same mint+rule+digest
      const dup = this.db
        .prepare(
          'SELECT id FROM sentinel_alerts WHERE mint = ? AND rule_type = ? AND evidence_digest = ? LIMIT 1'
        )
        .get(report.mint, alert.ruleType, report.evidenceDigest);
      if (dup) continue;

      const res = this.db
        .prepare(`
          INSERT INTO sentinel_alerts (
            watchlist_id, mint, symbol, rule_type, severity, summary,
            evidence_json, evidence_digest, action_draft_json, acknowledged, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
        `)
        .run(
          watch.id,
          report.mint,
          report.token?.symbol || watch.symbol || null,
          alert.ruleType,
          alert.severity,
          alert.summary,
          JSON.stringify(alert.evidence),
          report.evidenceDigest,
          JSON.stringify(alert.actionDraft),
          now
        );

      createdAlerts.push({
        id: Number(res.lastInsertRowid),
        watchlistId: watch.id,
        mint: report.mint,
        symbol: report.token?.symbol || watch.symbol || null,
        ruleType: alert.ruleType,
        severity: alert.severity,
        summary: alert.summary,
        evidence: alert.evidence,
        evidenceDigest: report.evidenceDigest,
        actionDraft: alert.actionDraft,
        acknowledged: false,
        createdAt: now,
      });
    }

    this.db
      .prepare(`
        UPDATE watchlist SET
          symbol = COALESCE(?, symbol),
          name = COALESCE(?, name),
          pool_address = COALESCE(?, pool_address),
          last_mint_authority = ?,
          last_freeze_authority = ?,
          last_risk_score = ?,
          last_verdict = ?,
          last_liquidity_usd = ?,
          last_price_usd = ?,
          last_evidence_digest = ?,
          last_checked_at = ?
        WHERE id = ?
      `)
      .run(
        report.token?.symbol || null,
        report.token?.name || null,
        report.poolAddress || null,
        report.onchain?.mintAuthority ?? null,
        report.onchain?.freezeAuthority ?? null,
        report.riskScore,
        report.verdict,
        report.market?.reserveInUsd ?? null,
        report.token?.priceUsd ?? null,
        report.evidenceDigest,
        now,
        watch.id
      );

    return createdAlerts;
  }

  listWatchlist() {
    return this.db
      .prepare('SELECT * FROM watchlist WHERE active = 1 ORDER BY created_at DESC')
      .all()
      .map((row) => ({
        id: row.id,
        mint: row.mint,
        symbol: row.symbol,
        name: row.name,
        poolAddress: row.pool_address,
        rules: {
          minLiquidityUsd: row.min_liquidity_usd,
          maxPriceDrop1hPct: row.max_price_drop_1h_pct,
          maxRiskScore: row.max_risk_score,
          alertOnAuthorityChange: Boolean(row.alert_on_authority_change),
        },
        lastState: {
          mintAuthority: row.last_mint_authority,
          freezeAuthority: row.last_freeze_authority,
          riskScore: row.last_risk_score,
          verdict: row.last_verdict,
          liquidityUsd: row.last_liquidity_usd,
          priceUsd: row.last_price_usd,
          evidenceDigest: row.last_evidence_digest,
          checkedAtUtc: row.last_checked_at,
        },
        createdAtUtc: row.created_at,
      }));
  }

  removeWatch(mint) {
    const info = this.db.prepare('DELETE FROM watchlist WHERE mint = ?').run(String(mint || '').trim());
    return info.changes > 0;
  }

  listAlerts(limit = 30) {
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 30));
    return this.db
      .prepare('SELECT * FROM sentinel_alerts ORDER BY id DESC LIMIT ?')
      .all(safeLimit)
      .map((row) => ({
        id: row.id,
        watchlistId: row.watchlist_id,
        mint: row.mint,
        symbol: row.symbol,
        ruleType: row.rule_type,
        severity: row.severity,
        summary: row.summary,
        evidence: JSON.parse(row.evidence_json),
        evidenceDigest: row.evidence_digest,
        actionDraft: JSON.parse(row.action_draft_json),
        acknowledged: Boolean(row.acknowledged),
        createdAtUtc: row.created_at,
      }));
  }

  acknowledgeAlert(alertId) {
    const info = this.db
      .prepare('UPDATE sentinel_alerts SET acknowledged = 1 WHERE id = ?')
      .run(Number(alertId));
    return info.changes > 0;
  }

  getStats() {
    const watchCount = this.db.prepare('SELECT COUNT(*) AS c FROM watchlist WHERE active = 1').get().c;
    const auditCount = this.db.prepare('SELECT COUNT(*) AS c FROM audit_history').get().c;
    const alertCount = this.db.prepare('SELECT COUNT(*) AS c FROM sentinel_alerts').get().c;
    const unackAlerts = this.db.prepare('SELECT COUNT(*) AS c FROM sentinel_alerts WHERE acknowledged = 0').get().c;
    return { watchCount, auditCount, alertCount, unackAlerts };
  }

  close() {
    this.db.close();
  }
}

export class SentinelRunner {
  constructor({ store, agent, intervalMs = 180000 }) {
    this.store = store;
    this.agent = agent;
    this.intervalMs = intervalMs;
    this.timer = null;
    this.running = false;
    this.lastRunAtUtc = null;
    this.lastRunSummary = null;
  }

  async pollOnce({ targetMint = null, forceRefresh = true } = {}) {
    if (this.running) {
      return { skipped: true, reason: 'poll_already_in_progress' };
    }
    this.running = true;
    const startedAtUtc = new Date().toISOString();
    const results = [];

    try {
      const watches = targetMint
        ? this.store.db.prepare('SELECT * FROM watchlist WHERE active = 1 AND mint = ?').all(targetMint)
        : this.store.db.prepare('SELECT * FROM watchlist WHERE active = 1 ORDER BY last_checked_at ASC').all();

      for (const watch of watches) {
        try {
          const report = await this.agent.auditSolanaToken(watch.mint, { forceRefresh });
          this.store.saveAudit(report);
          const newAlerts = this.store.recordCheckResult(watch, report);
          results.push({
            mint: watch.mint,
            symbol: report.token?.symbol || watch.symbol,
            status: 'ok',
            verdict: report.verdict,
            riskScore: report.riskScore,
            evidenceDigest: report.evidenceDigest,
            alertsTriggered: newAlerts.length,
            newAlerts,
          });
        } catch (err) {
          results.push({
            mint: watch.mint,
            symbol: watch.symbol,
            status: 'error',
            error: err.message,
          });
        }
      }

      this.lastRunAtUtc = new Date().toISOString();
      this.lastRunSummary = {
        startedAtUtc,
        completedAtUtc: this.lastRunAtUtc,
        checkedCount: results.length,
        totalAlertsTriggered: results.reduce((sum, r) => sum + (r.alertsTriggered || 0), 0),
        results,
      };
      return this.lastRunSummary;
    } finally {
      this.running = false;
    }
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.pollOnce({ forceRefresh: true }).catch(() => {});
    }, this.intervalMs);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
