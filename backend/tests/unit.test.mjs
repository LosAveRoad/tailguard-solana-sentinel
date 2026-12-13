import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { isValidSolanaAddress, SPL_TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from '../src/solana-rpc.mjs';
import {
  buildEvidenceReport,
  computeEvidenceDigest,
  verifyEvidenceDigest,
  canonicalStringify,
} from '../src/evidence-agent.mjs';
import { SentinelStore, evaluateSentinelRules } from '../src/sentinel-db.mjs';

test('isValidSolanaAddress validates Base58 mints and rejects malformed strings', () => {
  assert.equal(isValidSolanaAddress('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'), true);
  assert.equal(isValidSolanaAddress('So11111111111111111111111111111111111111112'), true);
  assert.equal(isValidSolanaAddress('7jHGjfwer6d7eMjvPuHJdxpRxsQk7TDZ7BxVyHEFpump'), true);
  assert.equal(isValidSolanaAddress('0x1234567890abcdef'), false);
  assert.equal(isValidSolanaAddress('short'), false);
  assert.equal(isValidSolanaAddress('invalid0OIlchars11111111111111111111111111'), false);
  assert.equal(isValidSolanaAddress(''), false);
});

test('buildEvidenceReport detects critical rug vectors, binds 100% evidence, and detects digest tampering', () => {
  const mint = 'RugTestMint11111111111111111111111111111111';
  const nowIso = '2026-12-10T02:30:00.000Z';

  const report = buildEvidenceReport({
    mint,
    generatedAtUtc: nowIso,
    solanaMint: {
      exists: true,
      isMint: true,
      mint,
      ownerProgram: TOKEN_2022_PROGRAM_ID,
      programName: 'spl-token-2022',
      tokenStandard: 'Token-2022',
      decimals: 6,
      supplyRaw: '1000000000000000',
      supplyUi: 1_000_000_000,
      mintAuthority: 'AttackerMintAuth111111111111111111111111111',
      freezeAuthority: 'AttackerFreezeAuth1111111111111111111111111',
      extensions: [
        { name: 'permanentDelegate', state: { delegate: 'DelegateDrainer11111111111111111111111111' } },
        { name: 'transferFeeConfig', state: { newerTransferFee: { transferFeeBasisPoints: 1000 } } },
      ],
      extensionFlags: {
        hasPermanentDelegate: true,
        permanentDelegate: 'DelegateDrainer11111111111111111111111111',
        hasTransferHook: false,
        transferHookProgramId: null,
        transferFeeBps: 1000,
        defaultAccountState: null,
        onchainName: 'RugCoin',
        onchainSymbol: 'RUG',
      },
      solanaSlot: 479632000,
      fetchedAtUtc: nowIso,
      endpoint: 'https://api.mainnet-beta.solana.com#getAccountInfo',
    },
    largestAccounts: {
      status: 'ok',
      solanaSlot: 479632000,
      fetchedAtUtc: nowIso,
      endpoint: 'https://api.mainnet-beta.solana.com#getTokenLargestAccounts',
      accounts: [
        { rank: 1, tokenAccount: 'Acc1', owner: 'Whale1', pctOfSupply: 42.5, isLiquidityPool: false },
        { rank: 2, tokenAccount: 'Acc2', owner: 'Whale2', pctOfSupply: 29.0, isLiquidityPool: false },
      ],
      metrics: {
        rawTop1Pct: 42.5,
        rawTop5Pct: 71.5,
        rawTop10Pct: 71.5,
        nonLpTop1Pct: 42.5,
        nonLpTop5Pct: 71.5,
        nonLpTop10Pct: 71.5,
        lpVaultsTagged: 0,
      },
    },
    cgToken: {
      found: true,
      mode: 'geckoterminal_public',
      endpoint: `https://api.geckoterminal.com/api/v2/networks/solana/tokens/${mint}?include=top_pools`,
      fetchedAtUtc: nowIso,
      token: {
        address: mint,
        name: 'RugCoin',
        symbol: 'RUG',
        decimals: 6,
        coingeckoCoinId: null,
        priceUsd: 0.00001,
        fdvUsd: 180000,
        totalReserveInUsd: 2100,
      },
      topPools: [],
      primaryPool: {
        poolAddress: 'PoolAddr11111111111111111111111111111111111',
        name: 'RUG / SOL',
        dexName: 'Pump.fun',
        poolCreatedAt: '2026-12-10T02:00:00.000Z',
        baseTokenPriceUsd: 0.00001,
        reserveInUsd: 2100,
        fdvUsd: 180000,
        priceChangePct: { m5: -12, m15: -30, m30: -45, h1: -68, h6: -68, h24: -68 },
        volumeUsd: { h1: 4200, h24: 4200 },
        transactions: {
          h1: { buys: 120, sells: 780, buyers: 50, sellers: 210, unique_traders: 230 },
          h24: { buys: 120, sells: 780, buyers: 50, sellers: 210, unique_traders: 230 },
        },
      },
    },
    cgInfo: {
      found: true,
      endpoint: `https://api.geckoterminal.com/api/v2/networks/solana/tokens/${mint}/info`,
      fetchedAtUtc: nowIso,
      info: {
        developerAddress: 'DevWallet1111111111111111111111111111111111',
        developerHoldingPct: 12.5,
        isHoneypot: 'no',
        gtScore: 22.5,
        holders: { count: 44, top10Pct: 71.5, lastUpdatedUtc: nowIso },
      },
    },
  });

  assert.equal(report.verdict, 'CRITICAL_RUG');
  assert.ok(report.riskScore >= 85, `Expected critical risk score >= 85, got ${report.riskScore}`);
  assert.ok(report.claims.some((c) => c.id === 'claim_mint_authority' && c.severity === 'CRITICAL'));
  assert.ok(report.claims.some((c) => c.id === 'claim_freeze_authority' && c.severity === 'CRITICAL'));
  assert.ok(report.claims.some((c) => c.id === 'claim_t22_permanent_delegate' && c.severity === 'CRITICAL'));
  assert.ok(report.claims.some((c) => c.id === 'claim_wash_bot_churn' && c.severity === 'HIGH'));
  assert.equal(report.actionDraft.policy, 'BLOCK_SWAP');

  // Verify grounding & digest
  const check = verifyEvidenceDigest(report);
  assert.equal(check.valid, true);
  assert.equal(check.digestMatches, true);
  assert.equal(check.groundingComplete, true);
  assert.equal(check.ungroundedItems.length, 0);
  assert.ok(check.evidenceItemCount >= report.claims.length);

  // Tamper test: mutating riskScore or observedValue MUST break digest verification
  const tamperedScore = structuredClone(report);
  tamperedScore.riskScore = 10;
  const tamperedCheck = verifyEvidenceDigest(tamperedScore);
  assert.equal(tamperedCheck.valid, false);
  assert.equal(tamperedCheck.digestMatches, false);

  // Re-ordering keys in an object preserves canonical digest
  assert.equal(canonicalStringify({ b: 1, a: 2 }), canonicalStringify({ a: 2, b: 1 }));
  assert.equal(computeEvidenceDigest(report), report.evidenceDigest);
});

test('SentinelStore persists watchlist, detects authority mutation, and creates grounded alerts', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tailguard-unit-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  const store = new SentinelStore(dbPath);

  try {
    const mint = 'SafeMint11111111111111111111111111111111111';
    const t1 = '2026-12-10T01:00:00.000Z';
    const t2 = '2026-12-10T02:00:00.000Z';

    const baselineReport = buildEvidenceReport({
      mint,
      generatedAtUtc: t1,
      solanaMint: {
        exists: true,
        isMint: true,
        mint,
        ownerProgram: SPL_TOKEN_PROGRAM_ID,
        tokenStandard: 'SPL Token',
        decimals: 6,
        supplyRaw: '1000000000000',
        supplyUi: 1_000_000,
        mintAuthority: null,
        freezeAuthority: null,
        extensions: [],
        extensionFlags: {},
        solanaSlot: 479600000,
        fetchedAtUtc: t1,
        endpoint: 'https://api.mainnet-beta.solana.com#getAccountInfo',
      },
      cgToken: {
        found: true,
        endpoint: `https://api.geckoterminal.com/api/v2/networks/solana/tokens/${mint}?include=top_pools`,
        fetchedAtUtc: t1,
        token: { address: mint, name: 'CleanToken', symbol: 'CLEAN', coingeckoCoinId: 'clean-token', priceUsd: 1.0, totalReserveInUsd: 250000 },
        primaryPool: {
          poolAddress: 'CleanPool1111111111111111111111111111111111',
          name: 'CLEAN / SOL',
          dexName: 'Orca',
          poolCreatedAt: '2026-10-01T00:00:00.000Z',
          baseTokenPriceUsd: 1.0,
          reserveInUsd: 250000,
          fdvUsd: 1000000,
          priceChangePct: { m5: 0.1, h1: 0.4, h6: 1.2, h24: 2.0 },
          volumeUsd: { h1: 5000, h24: 80000 },
          transactions: { h1: { buys: 20, sells: 18, unique_traders: 30 }, h24: { buys: 200, sells: 190, unique_traders: 220 } },
        },
      },
      cgInfo: {
        found: true,
        endpoint: `https://api.geckoterminal.com/api/v2/networks/solana/tokens/${mint}/info`,
        fetchedAtUtc: t1,
        info: { gtScore: 84, developerHoldingPct: 0.2, holders: { count: 4500, top10Pct: 18.5, lastUpdatedUtc: t1 } },
      },
    });

    assert.equal(baselineReport.verdict, 'SAFE');
    const auditId = store.saveAudit(baselineReport);
    assert.ok(auditId > 0);

    const { watch, newAlerts } = store.upsertWatch(
      { mint, minLiquidityUsd: 100000, maxPriceDrop1hPct: -15, maxRiskScore: 55, alertOnAuthorityChange: true },
      baselineReport
    );
    assert.equal(newAlerts.length, 0);
    assert.equal(watch.last_verdict, 'SAFE');

    // Now simulate sudden liquidity drain + 1h crash + authority mutation
    const mutatedReport = buildEvidenceReport({
      mint,
      generatedAtUtc: t2,
      solanaMint: {
        exists: true,
        isMint: true,
        mint,
        ownerProgram: SPL_TOKEN_PROGRAM_ID,
        tokenStandard: 'SPL Token',
        decimals: 6,
        supplyRaw: '1000000000000',
        supplyUi: 1_000_000,
        mintAuthority: 'HijackAuthority1111111111111111111111111111',
        freezeAuthority: null,
        extensions: [],
        extensionFlags: {},
        solanaSlot: 479610000,
        fetchedAtUtc: t2,
        endpoint: 'https://api.mainnet-beta.solana.com#getAccountInfo',
      },
      cgToken: {
        found: true,
        endpoint: `https://api.geckoterminal.com/api/v2/networks/solana/tokens/${mint}?include=top_pools`,
        fetchedAtUtc: t2,
        token: { address: mint, name: 'CleanToken', symbol: 'CLEAN', coingeckoCoinId: null, priceUsd: 0.4, totalReserveInUsd: 12000 },
        primaryPool: {
          poolAddress: 'CleanPool1111111111111111111111111111111111',
          name: 'CLEAN / SOL',
          dexName: 'Orca',
          poolCreatedAt: '2026-10-01T00:00:00.000Z',
          baseTokenPriceUsd: 0.4,
          reserveInUsd: 12000,
          fdvUsd: 400000,
          priceChangePct: { m5: -10, h1: -32, h6: -45, h24: -60 },
          volumeUsd: { h1: 20000, h24: 90000 },
          transactions: { h1: { buys: 5, sells: 55, unique_traders: 40 }, h24: { buys: 80, sells: 220, unique_traders: 180 } },
        },
      },
      cgInfo: {
        found: true,
        endpoint: `https://api.geckoterminal.com/api/v2/networks/solana/tokens/${mint}/info`,
        fetchedAtUtc: t2,
        info: { gtScore: 30, developerHoldingPct: 0.2, holders: { count: 4500, top10Pct: 18.5, lastUpdatedUtc: t2 } },
      },
    });

    const triggered = evaluateSentinelRules(watch, mutatedReport);
    const ruleTypes = triggered.map((t) => t.ruleType);
    assert.ok(ruleTypes.includes('LIQUIDITY_BREACH'));
    assert.ok(ruleTypes.includes('PRICE_DUMP_1H'));
    assert.ok(ruleTypes.includes('RISK_SCORE_BREACH'));
    assert.ok(ruleTypes.includes('AUTHORITY_MUTATION'));

    const persistedAlerts = store.recordCheckResult(watch, mutatedReport);
    assert.equal(persistedAlerts.length, 4);
    for (const alert of persistedAlerts) {
      assert.ok(Array.isArray(alert.evidence) && alert.evidence.length > 0);
      assert.equal(alert.evidenceDigest, mutatedReport.evidenceDigest);
    }

    const fetchedByDigest = store.getAuditByDigest(baselineReport.evidenceDigest);
    assert.equal(fetchedByDigest.report.evidenceDigest, baselineReport.evidenceDigest);
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
