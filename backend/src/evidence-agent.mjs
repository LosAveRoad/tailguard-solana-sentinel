import crypto from 'node:crypto';
import { isValidSolanaAddress } from './solana-rpc.mjs';

export const REPORT_SCHEMA_VERSION = 'tailguard.grounded-audit.v1';

/**
 * Deterministic recursive key-sorted canonical JSON serialization for reproducible SHA-256 digests.
 */
export function canonicalStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? 'null' : canonicalStringify(item))).join(',')}]`;
  }
  const keys = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify(value[k])}`).join(',')}}`;
}

export function extractDigestPayload(report) {
  return {
    schemaVersion: report.schemaVersion,
    mint: report.mint,
    poolAddress: report.poolAddress ?? null,
    verdict: report.verdict,
    riskScore: report.riskScore,
    claims: report.claims,
    whyDidItMove: report.whyDidItMove,
    rawAnchors: report.rawAnchors,
  };
}

export function computeEvidenceDigest(report) {
  const canonical = canonicalStringify(extractDigestPayload(report));
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

function validateEvidenceItem(ev, parentId) {
  const issues = [];
  if (!ev || typeof ev !== 'object') {
    return [`${parentId}: evidence item is not an object`];
  }
  if (!ev.source || typeof ev.source !== 'string') issues.push(`${parentId}: missing source`);
  if (!ev.endpoint || typeof ev.endpoint !== 'string') issues.push(`${parentId}: missing endpoint`);
  if (!ev.jsonPath || typeof ev.jsonPath !== 'string') issues.push(`${parentId}: missing jsonPath`);
  if (!('observedValue' in ev) || ev.observedValue === undefined) issues.push(`${parentId}: missing observedValue`);
  if (!ev.slotOrTimestamp || typeof ev.slotOrTimestamp !== 'string') issues.push(`${parentId}: missing slotOrTimestamp`);
  return issues;
}

export function verifyEvidenceDigest(report) {
  if (!report || typeof report !== 'object') {
    return {
      valid: false,
      digestMatches: false,
      groundingComplete: false,
      expectedDigest: null,
      computedDigest: null,
      claimCount: 0,
      driverCount: 0,
      evidenceItemCount: 0,
      ungroundedItems: ['report is missing or not an object'],
    };
  }

  const expectedDigest = typeof report.evidenceDigest === 'string' ? report.evidenceDigest : null;
  const computedDigest = computeEvidenceDigest(report);

  let digestMatches = false;
  if (expectedDigest && expectedDigest.length === computedDigest.length) {
    try {
      digestMatches = crypto.timingSafeEqual(
        Buffer.from(expectedDigest, 'utf8'),
        Buffer.from(computedDigest, 'utf8')
      );
    } catch {
      digestMatches = false;
    }
  }

  const ungroundedItems = [];
  let evidenceItemCount = 0;

  const claims = Array.isArray(report.claims) ? report.claims : [];
  for (const claim of claims) {
    if (!Array.isArray(claim.evidence) || claim.evidence.length === 0) {
      ungroundedItems.push(`claim:${claim?.id || 'unknown'} has no evidence citations`);
      continue;
    }
    for (const ev of claim.evidence) {
      evidenceItemCount += 1;
      ungroundedItems.push(...validateEvidenceItem(ev, `claim:${claim.id}`));
    }
  }

  const drivers = Array.isArray(report?.whyDidItMove?.drivers) ? report.whyDidItMove.drivers : [];
  for (const driver of drivers) {
    if (!Array.isArray(driver.evidence) || driver.evidence.length === 0) {
      ungroundedItems.push(`driver:${driver?.id || 'unknown'} has no evidence citations`);
      continue;
    }
    for (const ev of driver.evidence) {
      evidenceItemCount += 1;
      ungroundedItems.push(...validateEvidenceItem(ev, `driver:${driver.id}`));
    }
  }

  const groundingComplete = claims.length > 0 && ungroundedItems.length === 0;

  return {
    valid: Boolean(digestMatches && groundingComplete),
    digestMatches,
    groundingComplete,
    expectedDigest,
    computedDigest,
    claimCount: claims.length,
    driverCount: drivers.length,
    evidenceItemCount,
    ungroundedItems,
  };
}

function fmtUsd(n) {
  if (n === null || n === undefined || !Number.isFinite(n)) return 'N/A';
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(2)}K`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  return `$${n.toPrecision(4)}`;
}

function fmtPct(n) {
  if (n === null || n === undefined || !Number.isFinite(n)) return 'N/A';
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toFixed(2)}%`;
}

function makeEvidenceFactory() {
  let seq = 0;
  return ({ source, endpoint, jsonPath, observedValue, threshold, slotOrTimestamp }) => {
    seq += 1;
    return {
      id: `ev_${String(seq).padStart(2, '0')}`,
      source,
      endpoint,
      jsonPath,
      observedValue,
      threshold,
      slotOrTimestamp,
    };
  };
}

function computePoolAgeHours(poolCreatedAt, referenceIso) {
  if (!poolCreatedAt) return null;
  const createdMs = Date.parse(poolCreatedAt);
  const refMs = Date.parse(referenceIso);
  if (!Number.isFinite(createdMs) || !Number.isFinite(refMs)) return null;
  return Math.max(0, Number(((refMs - createdMs) / 3600000).toFixed(2)));
}

function buildWhyDidItMove({ primaryPool, cgToken, makeEv, poolAgeHours }) {
  const cgEndpoint = cgToken?.endpoint || 'coingecko_onchain:unavailable';
  const cgTs = cgToken?.fetchedAtUtc || new Date().toISOString();

  if (!primaryPool) {
    return {
      regime: 'NO_ACTIVE_DEX_POOL',
      headline: 'No active Solana DEX pool indexed on CoinGecko Onchain',
      summary: 'Unable to compute price movement attribution because no live liquidity pool was returned for this mint.',
      metrics: {
        priceChangePct: null,
        buyShare1hPct: null,
        buyShare24hPct: null,
        turnover24h: null,
        avgTradeUsd24h: null,
      },
      drivers: [
        {
          id: 'wdm_no_pool',
          signal: 'UNINDEXED_POOL',
          direction: 'neutral',
          explanation: 'CoinGecko Onchain returned 0 top pools for this Solana mint.',
          evidence: [
            makeEv({
              source: 'coingecko_onchain',
              endpoint: cgEndpoint,
              jsonPath: '$.included[?(@.type=="pool")]',
              observedValue: 0,
              threshold: '>= 1 active pool required for order-flow attribution',
              slotOrTimestamp: cgTs,
            }),
          ],
        },
      ],
    };
  }

  const pc = primaryPool.priceChangePct || {};
  const vol = primaryPool.volumeUsd || {};
  const tx1h = primaryPool.transactions?.h1 || null;
  const tx24h = primaryPool.transactions?.h24 || null;
  const reserve = primaryPool.reserveInUsd;

  const totalTx1h = tx1h ? (tx1h.buys || 0) + (tx1h.sells || 0) : 0;
  const totalTx24h = tx24h ? (tx24h.buys || 0) + (tx24h.sells || 0) : 0;
  const buyShare1hPct = totalTx1h > 0 ? Number((((tx1h.buys || 0) / totalTx1h) * 100).toFixed(2)) : null;
  const buyShare24hPct = totalTx24h > 0 ? Number((((tx24h.buys || 0) / totalTx24h) * 100).toFixed(2)) : null;
  const turnover24h = reserve && reserve > 0 && vol.h24 !== null ? Number((vol.h24 / reserve).toFixed(2)) : null;
  const turnover1h = reserve && reserve > 0 && vol.h1 !== null ? Number((vol.h1 / reserve).toFixed(2)) : null;
  const avgTradeUsd24h = totalTx24h > 0 && vol.h24 !== null ? Number((vol.h24 / totalTx24h).toFixed(2)) : null;

  const drivers = [];

  // 1. Multi-timeframe Price Trajectory Driver
  const h24 = pc.h24;
  const h6 = pc.h6;
  const h1 = pc.h1;
  const m5 = pc.m5;

  let priceDirection = 'neutral';
  let priceSignal = 'STABLE_RANGE';
  let priceExplanation = `24h move ${fmtPct(h24)} (1h ${fmtPct(h1)}, 5m ${fmtPct(m5)}) within a balanced intraday range.`;

  if (h24 !== null && h24 >= 100 && h1 !== null && h1 <= -8) {
    priceDirection = 'bearish_reversal';
    priceSignal = 'PARABOLIC_COOLOFF';
    priceExplanation = `Parabolic 24h surge (${fmtPct(h24)}) is facing short-term profit-taking (1h ${fmtPct(h1)}, 6h ${fmtPct(h6)}).`;
  } else if ((h24 !== null && h24 <= -50) || (h6 !== null && h6 <= -50)) {
    priceDirection = 'bearish';
    priceSignal = 'SEVERE_DRAWDOWN';
    priceExplanation = `Sharp sell-off: 24h ${fmtPct(h24)}, 6h ${fmtPct(h6)}, 1h ${fmtPct(h1)} indicating heavy distribution or post-launch dump.`;
  } else if (h24 !== null && h24 >= 35) {
    priceDirection = 'bullish';
    priceSignal = 'MOMENTUM_BREAKOUT';
    priceExplanation = `Strong upward expansion: 24h ${fmtPct(h24)} with 1h ${fmtPct(h1)} and 5m ${fmtPct(m5)}.`;
  } else if (h1 !== null && h1 <= -15) {
    priceDirection = 'bearish';
    priceSignal = 'SHORT_TERM_SELLOFF';
    priceExplanation = `Acute 1h pullback of ${fmtPct(h1)} (24h ${fmtPct(h24)}).`;
  }

  drivers.push({
    id: 'wdm_price_trajectory',
    signal: priceSignal,
    direction: priceDirection,
    explanation: priceExplanation,
    evidence: [
      makeEv({
        source: 'coingecko_onchain',
        endpoint: cgEndpoint,
        jsonPath: '$.included[0].attributes.price_change_percentage',
        observedValue: { m5, h1, h6, h24 },
        threshold: 'abs(h24) >= 35% breakout/drawdown; h1 <= -15% acute pullback',
        slotOrTimestamp: cgTs,
      }),
    ],
  });

  // 2. Order-Flow Imbalance Driver
  if (totalTx1h > 0 || totalTx24h > 0) {
    const refShare = buyShare1hPct ?? buyShare24hPct;
    const refWindow = buyShare1hPct !== null ? '1h' : '24h';
    const refTx = buyShare1hPct !== null ? tx1h : tx24h;
    const refTotal = buyShare1hPct !== null ? totalTx1h : totalTx24h;

    let flowDir = 'neutral';
    let flowSignal = 'BALANCED_FLOW';
    let flowExp = `${refWindow} order flow is balanced (${refTx.buys} buys vs ${refTx.sells} sells; ${refShare}% buy share across ${refTx.unique_traders ?? 'N/A'} unique traders).`;

    if (refShare !== null && refShare >= 62 && refTotal >= 15) {
      flowDir = 'bullish';
      flowSignal = 'BUY_DOMINATED_FLOW';
      flowExp = `${refWindow} buy pressure dominates (${refShare}% buys: ${refTx.buys} buys vs ${refTx.sells} sells across ${refTx.unique_traders ?? 'N/A'} unique traders).`;
    } else if (refShare !== null && refShare <= 38 && refTotal >= 15) {
      flowDir = 'bearish';
      flowSignal = 'SELL_DOMINATED_FLOW';
      flowExp = `${refWindow} sell pressure dominates (${(100 - refShare).toFixed(1)}% sells: ${refTx.sells} sells vs ${refTx.buys} buys across ${refTx.unique_traders ?? 'N/A'} unique traders).`;
    }

    drivers.push({
      id: 'wdm_order_flow',
      signal: flowSignal,
      direction: flowDir,
      explanation: flowExp,
      evidence: [
        makeEv({
          source: 'coingecko_onchain',
          endpoint: cgEndpoint,
          jsonPath: `$.included[0].attributes.transactions.${refWindow === '1h' ? 'h1' : 'h24'}`,
          observedValue: {
            buys: refTx.buys,
            sells: refTx.sells,
            buyers: refTx.buyers ?? null,
            sellers: refTx.sellers ?? null,
            unique_traders: refTx.unique_traders ?? null,
            buySharePct: refShare,
          },
          threshold: '>= 62% buy dominance or <= 38% sell dominance (min 15 tx)',
          slotOrTimestamp: cgTs,
        }),
      ],
    });
  }

  // 3. Volume / Liquidity Velocity & Wash-Bot Churn Driver
  if (turnover24h !== null) {
    let velSignal = 'NORMAL_TURNOVER';
    let velDir = 'neutral';
    let velExp = `24h volume ${fmtUsd(vol.h24)} turns over pool reserve ${fmtUsd(reserve)} ${turnover24h}x (avg trade ${fmtUsd(avgTradeUsd24h)}).`;

    if (avgTradeUsd24h !== null && avgTradeUsd24h < 10 && totalTx24h >= 500) {
      velSignal = 'MICRO_TX_BOT_CHURN';
      velDir = 'warning';
      velExp = `High transaction count (${totalTx24h.toLocaleString()} tx/24h) with tiny average trade size (${fmtUsd(avgTradeUsd24h)}) suggests automated volume-bot churn rather than organic demand.`;
    } else if (turnover24h >= 15) {
      velSignal = 'HYPER_TURNOVER';
      velDir = 'volatile';
      velExp = `Extreme liquidity velocity: 24h volume (${fmtUsd(vol.h24)}) is ${turnover24h}x pool reserves (${fmtUsd(reserve)}), magnifying price impact on every swap.`;
    } else if (turnover24h < 0.25) {
      velSignal = 'THIN_ACTIVITY';
      velDir = 'neutral';
      velExp = `Low capital velocity (${turnover24h}x 24h turnover on ${fmtUsd(reserve)} liquidity).`;
    }

    drivers.push({
      id: 'wdm_liquidity_velocity',
      signal: velSignal,
      direction: velDir,
      explanation: velExp,
      evidence: [
        makeEv({
          source: 'coingecko_onchain',
          endpoint: cgEndpoint,
          jsonPath: '$.included[0].attributes.volume_usd.h24 / $.included[0].attributes.reserve_in_usd',
          observedValue: {
            volume24hUsd: vol.h24,
            reserveInUsd: reserve,
            turnover24hRatio: turnover24h,
            avgTradeUsd24h,
            totalTx24h,
          },
          threshold: 'turnover >= 15x high volatility; avgTrade < $10 & tx >= 500 bot-churn flag',
          slotOrTimestamp: cgTs,
        }),
      ],
    });
  }

  // Determine overall regime
  let regime = 'RANGE_BOUND_STABLE';
  let headline = 'Balanced order flow with orderly liquidity turnover';
  if (drivers.some((d) => d.signal === 'MICRO_TX_BOT_CHURN')) {
    regime = 'MICRO_TX_BOT_CHURN';
    headline = 'Suspected micro-trade volume bot churn driving activity';
  } else if (priceSignal === 'PARABOLIC_COOLOFF') {
    regime = 'PARABOLIC_BREAKOUT_WITH_PROFIT_TAKING';
    headline = `Parabolic 24h rally (${fmtPct(h24)}) encountering short-term profit-taking`;
  } else if (priceSignal === 'SEVERE_DRAWDOWN') {
    regime = 'POST_LAUNCH_CAPITULATION';
    headline = `Severe drawdown (${fmtPct(h24)} 24h) driven by distribution into thin liquidity`;
  } else if (poolAgeHours !== null && poolAgeHours < 3) {
    regime = 'EARLY_PRICE_DISCOVERY';
    headline = `Freshly launched pool (${poolAgeHours.toFixed(1)}h old) in volatile price discovery`;
  } else if (priceSignal === 'MOMENTUM_BREAKOUT') {
    regime = 'BUY_SIDE_MOMENTUM';
    headline = `Upward momentum (${fmtPct(h24)} 24h) backed by ${turnover24h ?? 'N/A'}x pool turnover`;
  } else if (drivers.some((d) => d.signal === 'SELL_DOMINATED_FLOW')) {
    regime = 'SELL_PRESSURE_DISTRIBUTION';
    headline = `Sell-side order flow (${buyShare1hPct !== null ? (100 - buyShare1hPct).toFixed(0) : 'N/A'}% sells) weighing on price`;
  }

  const summary = drivers.map((d) => d.explanation).join(' ');

  return {
    regime,
    headline,
    summary,
    metrics: {
      priceChangePct: pc,
      buyShare1hPct,
      buyShare24hPct,
      turnover1h,
      turnover24h,
      avgTradeUsd24h,
      totalTx1h,
      totalTx24h,
    },
    drivers,
  };
}

/**
 * Pure deterministic grounded report builder.
 * Every risk claim and every movement driver is strictly tied to exact raw source observations.
 */
export function buildEvidenceReport({
  mint,
  solanaMint,
  largestAccounts = null,
  cgToken = null,
  cgInfo = null,
  cgDirectory = null,
  preferredPool = null,
  generatedAtUtc = new Date().toISOString(),
}) {
  const makeEv = makeEvidenceFactory();
  const claims = [];

  const primaryPool = preferredPool || cgToken?.primaryPool || null;
  const poolAddress = primaryPool?.poolAddress || null;
  const solSlotStr = solanaMint?.solanaSlot
    ? `slot:${solanaMint.solanaSlot} | ${solanaMint.fetchedAtUtc}`
    : solanaMint?.fetchedAtUtc || generatedAtUtc;
  const solEndpoint = solanaMint?.endpoint || 'solana_rpc:unavailable';

  const cgTokenEndpoint = cgToken?.endpoint || null;
  const cgTokenTs = cgToken?.fetchedAtUtc || generatedAtUtc;
  const cgInfoEndpoint = cgInfo?.endpoint || null;
  const cgInfoTs = cgInfo?.fetchedAtUtc || generatedAtUtc;

  const coingeckoCoinId =
    cgToken?.token?.coingeckoCoinId ||
    cgInfo?.info?.coingeckoCoinId ||
    primaryPool?.baseToken?.coingeckoCoinId ||
    null;

  const reserveInUsd = primaryPool?.reserveInUsd ?? cgToken?.token?.totalReserveInUsd ?? null;
  const totalReserveInUsd = cgToken?.token?.totalReserveInUsd ?? reserveInUsd;
  const marketCapRank = cgDirectory?.metadata?.marketCapRank ?? null;

  // Institutional blue-chip heuristic (strictly grounded in CoinGecko rank + deep liquidity)
  const isRegulatedOrBlueChip = Boolean(
    coingeckoCoinId &&
      ((marketCapRank !== null && marketCapRank <= 60) || (totalReserveInUsd !== null && totalReserveInUsd >= 10_000_000))
  );

  let authorityScore = 0;
  let holderScore = 0;
  let liquidityScore = 0;
  let microstructureScore = 0;
  let hardFloorScore = 0;

  // =========================================================================
  // PILLAR 1: SOLANA ON-CHAIN AUTHORITIES & TOKEN-2022 EXTENSIONS
  // =========================================================================
  if (solanaMint?.exists && solanaMint?.isMint) {
    // 1A. Mint Authority
    if (solanaMint.mintAuthority) {
      const delta = isRegulatedOrBlueChip ? 10 : 32;
      authorityScore += delta;
      const evList = [
        makeEv({
          source: 'solana_rpc',
          endpoint: solEndpoint,
          jsonPath: '$.result.value.data.parsed.info.mintAuthority',
          observedValue: solanaMint.mintAuthority,
          threshold: 'expected null (renounced)',
          slotOrTimestamp: solSlotStr,
        }),
      ];
      if (isRegulatedOrBlueChip && cgDirectory?.endpoint) {
        evList.push(
          makeEv({
            source: 'coingecko_directory',
            endpoint: cgDirectory.endpoint,
            jsonPath: '$.market_cap_rank',
            observedValue: marketCapRank,
            threshold: '<= 60 top-ranked institutional asset contextualizes active issuer authority',
            slotOrTimestamp: cgDirectory.fetchedAtUtc,
          })
        );
      }
      claims.push({
        id: 'claim_mint_authority',
        category: 'authority',
        severity: isRegulatedOrBlueChip ? 'MEDIUM' : 'CRITICAL',
        pointsDelta: delta,
        title: isRegulatedOrBlueChip
          ? 'Centralized Issuer Mint Authority Active (Top-Ranked Asset)'
          : 'Active Mint Authority — Unlimited Supply Dilution Risk',
        detail: isRegulatedOrBlueChip
          ? `Mint authority is held by ${solanaMint.mintAuthority}. Expected for regulated/wrapped assets ranked #${marketCapRank ?? 'top'} on CoinGecko, but represents centralized issuance trust.`
          : `Authority ${solanaMint.mintAuthority} can mint unlimited additional tokens at any slot, enabling instant liquidity drain.`,
        evidence: evList,
      });
    } else {
      claims.push({
        id: 'claim_mint_authority',
        category: 'authority',
        severity: 'PASS',
        pointsDelta: 0,
        title: 'Mint Authority Renounced (Immutable Supply)',
        detail: `On-chain mintAuthority is null at slot ${solanaMint.solanaSlot}; no wallet can inflate token supply.`,
        evidence: [
          makeEv({
            source: 'solana_rpc',
            endpoint: solEndpoint,
            jsonPath: '$.result.value.data.parsed.info.mintAuthority',
            observedValue: null,
            threshold: 'expected null (renounced)',
            slotOrTimestamp: solSlotStr,
          }),
        ],
      });
    }

    // 1B. Freeze Authority
    if (solanaMint.freezeAuthority) {
      const delta = isRegulatedOrBlueChip ? 8 : 28;
      authorityScore += delta;
      claims.push({
        id: 'claim_freeze_authority',
        category: 'authority',
        severity: isRegulatedOrBlueChip ? 'MEDIUM' : 'CRITICAL',
        pointsDelta: delta,
        title: isRegulatedOrBlueChip
          ? 'Issuer Freeze Authority Active (Compliance Control)'
          : 'Active Freeze Authority — Wallet Blacklist / Honeypot Risk',
        detail: isRegulatedOrBlueChip
          ? `Freeze authority ${solanaMint.freezeAuthority} can freeze individual token accounts (standard for regulated stablecoins/wrapped tokens).`
          : `Authority ${solanaMint.freezeAuthority} can freeze buyer token accounts on-chain, blocking exits (classic honeypot vector).`,
        evidence: [
          makeEv({
            source: 'solana_rpc',
            endpoint: solEndpoint,
            jsonPath: '$.result.value.data.parsed.info.freezeAuthority',
            observedValue: solanaMint.freezeAuthority,
            threshold: 'expected null (renounced)',
            slotOrTimestamp: solSlotStr,
          }),
        ],
      });
    } else {
      claims.push({
        id: 'claim_freeze_authority',
        category: 'authority',
        severity: 'PASS',
        pointsDelta: 0,
        title: 'Freeze Authority Renounced (No Blacklist Backdoor)',
        detail: `On-chain freezeAuthority is null at slot ${solanaMint.solanaSlot}; holder accounts cannot be frozen.`,
        evidence: [
          makeEv({
            source: 'solana_rpc',
            endpoint: solEndpoint,
            jsonPath: '$.result.value.data.parsed.info.freezeAuthority',
            observedValue: null,
            threshold: 'expected null (renounced)',
            slotOrTimestamp: solSlotStr,
          }),
        ],
      });
    }

    // 1C. Token Program & Token-2022 Extensions Audit
    const flags = solanaMint.extensionFlags || {};
    const extNames = (solanaMint.extensions || []).map((e) => e.name);

    if (flags.hasPermanentDelegate) {
      authorityScore += 35;
      hardFloorScore = Math.max(hardFloorScore, 82);
      claims.push({
        id: 'claim_t22_permanent_delegate',
        category: 'token2022',
        severity: 'CRITICAL',
        pointsDelta: 35,
        title: 'Token-2022 Permanent Delegate Detected',
        detail: `Delegate ${flags.permanentDelegate} has unrestricted authority to transfer or burn tokens from ANY holder wallet without consent.`,
        evidence: [
          makeEv({
            source: 'solana_rpc',
            endpoint: solEndpoint,
            jsonPath: '$.result.value.data.parsed.info.extensions[?(@.extension=="permanentDelegate")].state.delegate',
            observedValue: flags.permanentDelegate,
            threshold: 'must be absent for non-custodial tokens',
            slotOrTimestamp: solSlotStr,
          }),
        ],
      });
    }

    if (flags.hasTransferHook) {
      authorityScore += 18;
      claims.push({
        id: 'claim_t22_transfer_hook',
        category: 'token2022',
        severity: 'HIGH',
        pointsDelta: 18,
        title: 'Token-2022 Arbitrary Transfer Hook Active',
        detail: `Every token transfer invokes external program ${flags.transferHookProgramId}, which can dynamically block sells or siphon fees.`,
        evidence: [
          makeEv({
            source: 'solana_rpc',
            endpoint: solEndpoint,
            jsonPath: '$.result.value.data.parsed.info.extensions[?(@.extension=="transferHook")].state.programId',
            observedValue: flags.transferHookProgramId,
            threshold: 'must be null / unaudited hook risks sell-block',
            slotOrTimestamp: solSlotStr,
          }),
        ],
      });
    }

    if (flags.defaultAccountState === 'frozen') {
      authorityScore += 30;
      hardFloorScore = Math.max(hardFloorScore, 80);
      claims.push({
        id: 'claim_t22_default_frozen',
        category: 'token2022',
        severity: 'CRITICAL',
        pointsDelta: 30,
        title: 'Token-2022 Default Account State Frozen',
        detail: 'New token accounts initialize in a frozen state by default, preventing transfers until thawed by authority.',
        evidence: [
          makeEv({
            source: 'solana_rpc',
            endpoint: solEndpoint,
            jsonPath: '$.result.value.data.parsed.info.extensions[?(@.extension=="defaultAccountState")].state.accountState',
            observedValue: flags.defaultAccountState,
            threshold: 'expected initialized (not frozen)',
            slotOrTimestamp: solSlotStr,
          }),
        ],
      });
    }

    if (flags.transferFeeBps !== null && flags.transferFeeBps > 0) {
      const highFee = flags.transferFeeBps > 500;
      const delta = highFee ? 22 : 10;
      authorityScore += delta;
      claims.push({
        id: 'claim_t22_transfer_fee',
        category: 'token2022',
        severity: highFee ? 'HIGH' : 'MEDIUM',
        pointsDelta: delta,
        title: `Token-2022 Protocol Transfer Tax (${(flags.transferFeeBps / 100).toFixed(2)}%)`,
        detail: `Protocol-level transferFeeConfig deducts ${flags.transferFeeBps} bps on every token movement.`,
        evidence: [
          makeEv({
            source: 'solana_rpc',
            endpoint: solEndpoint,
            jsonPath: '$.result.value.data.parsed.info.extensions[?(@.extension=="transferFeeConfig")].state.newerTransferFee.transferFeeBasisPoints',
            observedValue: flags.transferFeeBps,
            threshold: '<= 0 bps expected for zero-tax SPL tokens',
            slotOrTimestamp: solSlotStr,
          }),
        ],
      });
    }

    if (
      !flags.hasPermanentDelegate &&
      !flags.hasTransferHook &&
      flags.defaultAccountState !== 'frozen' &&
      !(flags.transferFeeBps > 0)
    ) {
      claims.push({
        id: 'claim_token_standard',
        category: 'token2022',
        severity: 'PASS',
        pointsDelta: 0,
        title: `${solanaMint.tokenStandard} Program Clean (No Hazardous Extensions)`,
        detail:
          solanaMint.tokenStandard === 'Token-2022'
            ? `Token-2022 mint uses benign extensions only (${extNames.join(', ') || 'none'}); no permanentDelegate, transferHook, or transferFee detected.`
            : `Standard SPL Token program (${solanaMint.ownerProgram}) verified with ${solanaMint.decimals} decimals.`,
        evidence: [
          makeEv({
            source: 'solana_rpc',
            endpoint: solEndpoint,
            jsonPath: '$.result.value.owner',
            observedValue: solanaMint.ownerProgram,
            threshold: 'SPL Token or benign Token-2022 extensions only',
            slotOrTimestamp: solSlotStr,
          }),
          makeEv({
            source: 'solana_rpc',
            endpoint: solEndpoint,
            jsonPath: '$.result.value.data.parsed.info.extensions',
            observedValue: extNames,
            threshold: 'no permanentDelegate / transferHook / transferFee / defaultFrozen',
            slotOrTimestamp: solSlotStr,
          }),
        ],
      });
    }
  } else {
    authorityScore += 30;
    claims.push({
      id: 'claim_mint_missing',
      category: 'authority',
      severity: 'HIGH',
      pointsDelta: 30,
      title: 'Solana Mint Account Not Verified On-Chain',
      detail: 'Solana RPC did not return a valid SPL mint account for this address.',
      evidence: [
        makeEv({
          source: 'solana_rpc',
          endpoint: solEndpoint,
          jsonPath: '$.result.value',
          observedValue: null,
          threshold: 'expected initialized SPL mint account',
          slotOrTimestamp: solSlotStr,
        }),
      ],
    });
  }

  // =========================================================================
  // PILLAR 2: HOLDER CONCENTRATION & DEVELOPER EXPOSURE
  // =========================================================================
  const rpcTopMetrics = largestAccounts?.status === 'ok' ? largestAccounts.metrics : null;
  const cgHolders = cgInfo?.info?.holders || null;
  const devHoldingPct = cgInfo?.info?.developerHoldingPct ?? null;

  if (rpcTopMetrics && rpcTopMetrics.nonLpTop10Pct !== null) {
    const top1 = rpcTopMetrics.nonLpTop1Pct;
    const top10 = rpcTopMetrics.nonLpTop10Pct;
    let severity = 'PASS';
    let delta = 0;
    let title = `Top-10 Non-LP Concentration Healthy (${top10.toFixed(2)}%)`;
    let detail = `Solana RPC largest accounts show Top-1 non-LP holds ${top1?.toFixed(2) ?? 'N/A'}% and Top-10 non-LP holds ${top10.toFixed(2)}% (${rpcTopMetrics.lpVaultsTagged} LP vaults excluded).`;

    if ((top1 !== null && top1 >= 25) || top10 >= 65) {
      severity = 'CRITICAL';
      delta = 26;
      title = `Extreme Whale Concentration (Top-1: ${top1?.toFixed(1)}%, Top-10: ${top10.toFixed(1)}%)`;
      detail = `A handful of non-LP wallets control ${top10.toFixed(2)}% of total supply (Top-1 wallet: ${top1?.toFixed(2)}%), creating severe rug/dump risk.`;
    } else if (top10 >= 45) {
      severity = 'HIGH';
      delta = 16;
      title = `Elevated Top-10 Non-LP Concentration (${top10.toFixed(1)}%)`;
    } else if (top10 >= 30) {
      severity = 'MEDIUM';
      delta = 8;
      title = `Moderate Top-10 Non-LP Concentration (${top10.toFixed(1)}%)`;
    }

    holderScore += delta;
    claims.push({
      id: 'claim_holder_concentration',
      category: 'holders',
      severity,
      pointsDelta: delta,
      title,
      detail,
      evidence: [
        makeEv({
          source: 'solana_rpc',
          endpoint: largestAccounts.endpoint,
          jsonPath: '$.result.value[0:10]',
          observedValue: {
            nonLpTop1Pct: top1,
            nonLpTop5Pct: rpcTopMetrics.nonLpTop5Pct,
            nonLpTop10Pct: top10,
            rawTop10Pct: rpcTopMetrics.rawTop10Pct,
            lpVaultsTagged: rpcTopMetrics.lpVaultsTagged,
          },
          threshold: 'Top-10 non-LP < 30% healthy; >= 45% high; >= 65% critical',
          slotOrTimestamp: `slot:${largestAccounts.solanaSlot} | ${largestAccounts.fetchedAtUtc}`,
        }),
      ],
    });
  } else if (cgHolders && cgHolders.top10Pct !== null) {
    const top10 = cgHolders.top10Pct;
    let severity = 'PASS';
    let delta = 0;
    let title = `Top-10 Holder Share Distributed (${top10.toFixed(2)}%)`;
    let detail = `CoinGecko Onchain holder distribution reports Top-10 holders own ${top10.toFixed(2)}% across ${cgHolders.count?.toLocaleString() ?? 'N/A'} wallets.`;

    if (top10 >= 65) {
      severity = 'CRITICAL';
      delta = 24;
      title = `Severe Top-10 Holder Concentration (${top10.toFixed(1)}%)`;
      detail = `Top-10 wallets control ${top10.toFixed(2)}% of supply across ${cgHolders.count?.toLocaleString() ?? 'N/A'} holders, creating acute whale-dump exposure.`;
    } else if (top10 >= 45) {
      severity = 'HIGH';
      delta = 15;
      title = `High Top-10 Holder Concentration (${top10.toFixed(1)}%)`;
    } else if (top10 >= 30) {
      severity = 'MEDIUM';
      delta = 7;
      title = `Moderate Top-10 Holder Concentration (${top10.toFixed(1)}%)`;
    }

    holderScore += delta;
    const evList = [
      makeEv({
        source: 'coingecko_onchain',
        endpoint: cgInfoEndpoint,
        jsonPath: '$.data.attributes.holders.distribution_percentage.top_10',
        observedValue: top10,
        threshold: '< 30% healthy; >= 45% high; >= 65% critical',
        slotOrTimestamp: cgHolders.lastUpdatedUtc || cgInfoTs,
      }),
    ];
    if (cgHolders.count !== null) {
      evList.push(
        makeEv({
          source: 'coingecko_onchain',
          endpoint: cgInfoEndpoint,
          jsonPath: '$.data.attributes.holders.count',
          observedValue: cgHolders.count,
          threshold: '>= 100 holders expected for organic distribution',
          slotOrTimestamp: cgHolders.lastUpdatedUtc || cgInfoTs,
        })
      );
    }
    claims.push({
      id: 'claim_holder_concentration',
      category: 'holders',
      severity,
      pointsDelta: delta,
      title,
      detail,
      evidence: evList,
    });
  } else {
    holderScore += 10;
    claims.push({
      id: 'claim_holder_concentration',
      category: 'holders',
      severity: 'MEDIUM',
      pointsDelta: 10,
      title: 'Holder Distribution Unindexed / Public RPC Throttled',
      detail: `Neither Solana public RPC getTokenLargestAccounts (${largestAccounts?.rpcErrorCode ?? 'unavailable'}) nor CoinGecko holder snapshot was available for this mint yet.`,
      evidence: [
        makeEv({
          source: 'solana_rpc',
          endpoint: largestAccounts?.endpoint || solEndpoint,
          jsonPath: '$.error.code',
          observedValue: largestAccounts?.rpcErrorCode ?? 'unavailable',
          threshold: 'requires non-throttled RPC or indexed CoinGecko holder snapshot',
          slotOrTimestamp: largestAccounts?.fetchedAtUtc || generatedAtUtc,
        }),
      ],
    });
  }

  // 2B. Holder Count Check (if very small)
  if (cgHolders?.count !== null && cgHolders?.count !== undefined && cgHolders.count < 100) {
    holderScore += 12;
    claims.push({
      id: 'claim_low_holder_count',
      category: 'holders',
      severity: 'HIGH',
      pointsDelta: 12,
      title: `Thin Holder Base (${cgHolders.count} Wallets)`,
      detail: `Only ${cgHolders.count} wallets hold this mint, signaling early-stage or tightly controlled distribution.`,
      evidence: [
        makeEv({
          source: 'coingecko_onchain',
          endpoint: cgInfoEndpoint,
          jsonPath: '$.data.attributes.holders.count',
          observedValue: cgHolders.count,
          threshold: '>= 100 unique holders',
          slotOrTimestamp: cgHolders.lastUpdatedUtc || cgInfoTs,
        }),
      ],
    });
  }

  // 2C. Developer Wallet Exposure
  if (devHoldingPct !== null && cgInfoEndpoint) {
    if (devHoldingPct >= 5) {
      holderScore += 14;
      claims.push({
        id: 'claim_dev_holding',
        category: 'holders',
        severity: 'HIGH',
        pointsDelta: 14,
        title: `Deployer Retains ${devHoldingPct.toFixed(2)}% of Supply`,
        detail: `Developer address ${cgInfo.info.developerAddress || 'identified'} still holds ${devHoldingPct.toFixed(2)}% of token supply.`,
        evidence: [
          makeEv({
            source: 'coingecko_onchain',
            endpoint: cgInfoEndpoint,
            jsonPath: '$.data.attributes.developer_holding_percentage',
            observedValue: devHoldingPct,
            threshold: '< 1% low; >= 5% high insider dump risk',
            slotOrTimestamp: cgInfoTs,
          }),
        ],
      });
    } else if (devHoldingPct >= 1) {
      holderScore += 6;
      claims.push({
        id: 'claim_dev_holding',
        category: 'holders',
        severity: 'MEDIUM',
        pointsDelta: 6,
        title: `Deployer Holds ${devHoldingPct.toFixed(2)}% of Supply`,
        detail: `Deployer wallet ${cgInfo.info.developerAddress || 'identified'} maintains a moderate ${devHoldingPct.toFixed(2)}% position.`,
        evidence: [
          makeEv({
            source: 'coingecko_onchain',
            endpoint: cgInfoEndpoint,
            jsonPath: '$.data.attributes.developer_holding_percentage',
            observedValue: devHoldingPct,
            threshold: '< 1% preferred',
            slotOrTimestamp: cgInfoTs,
          }),
        ],
      });
    } else {
      claims.push({
        id: 'claim_dev_holding',
        category: 'holders',
        severity: 'PASS',
        pointsDelta: 0,
        title: `Minimal Deployer Inventory (${devHoldingPct.toFixed(2)}%)`,
        detail: `Deployer wallet holds only ${devHoldingPct.toFixed(2)}% of supply, reducing direct dev-dump pressure.`,
        evidence: [
          makeEv({
            source: 'coingecko_onchain',
            endpoint: cgInfoEndpoint,
            jsonPath: '$.data.attributes.developer_holding_percentage',
            observedValue: devHoldingPct,
            threshold: '< 1% low insider exposure',
            slotOrTimestamp: cgInfoTs,
          }),
        ],
      });
    }
  }

  // =========================================================================
  // PILLAR 3: LIQUIDITY DEPTH, POOL MATURITY & VALUATION
  // =========================================================================
  const poolAgeHours = computePoolAgeHours(primaryPool?.poolCreatedAt, cgTokenTs);

  if (reserveInUsd !== null && cgTokenEndpoint) {
    let sev = 'PASS';
    let delta = 0;
    let title = `Deep Pool Liquidity (${fmtUsd(reserveInUsd)})`;
    let detail = `Primary pool (${primaryPool?.dexName || 'Solana DEX'}) holds ${fmtUsd(reserveInUsd)} in reserves (total across pools: ${fmtUsd(totalReserveInUsd)}).`;

    if (reserveInUsd < 5000) {
      sev = 'CRITICAL';
      delta = 24;
      title = `Critically Thin Liquidity (${fmtUsd(reserveInUsd)})`;
      detail = `Pool reserves of ${fmtUsd(reserveInUsd)} cannot absorb modest sells without severe slippage or instant rug depletion.`;
    } else if (reserveInUsd < 25000) {
      sev = 'HIGH';
      delta = 15;
      title = `Thin Long-Tail Liquidity (${fmtUsd(reserveInUsd)})`;
      detail = `Pool reserve of ${fmtUsd(reserveInUsd)} exposes traders to elevated price impact and rapid LP exit risk.`;
    } else if (reserveInUsd < 100000) {
      sev = 'MEDIUM';
      delta = 7;
      title = `Moderate Long-Tail Liquidity (${fmtUsd(reserveInUsd)})`;
      detail = `Pool holds ${fmtUsd(reserveInUsd)} in reserves — tradable for small size but watch LP depth closely.`;
    }

    liquidityScore += delta;
    claims.push({
      id: 'claim_liquidity_depth',
      category: 'liquidity',
      severity: sev,
      pointsDelta: delta,
      title,
      detail,
      evidence: [
        makeEv({
          source: 'coingecko_onchain',
          endpoint: cgTokenEndpoint,
          jsonPath: primaryPool ? '$.included[0].attributes.reserve_in_usd' : '$.data.attributes.total_reserve_in_usd',
          observedValue: reserveInUsd,
          threshold: '>= $100K healthy; $25K-$100K moderate; < $25K thin; < $5K critical',
          slotOrTimestamp: cgTokenTs,
        }),
      ],
    });
  } else if (cgTokenEndpoint) {
    liquidityScore += 20;
    claims.push({
      id: 'claim_liquidity_depth',
      category: 'liquidity',
      severity: 'HIGH',
      pointsDelta: 20,
      title: 'No Verified USD Liquidity Reserve',
      detail: 'CoinGecko Onchain did not report active USD pool reserves for this mint.',
      evidence: [
        makeEv({
          source: 'coingecko_onchain',
          endpoint: cgTokenEndpoint,
          jsonPath: '$.data.attributes.total_reserve_in_usd',
          observedValue: null,
          threshold: '>= $25,000 minimum tradable liquidity',
          slotOrTimestamp: cgTokenTs,
        }),
      ],
    });
  }

  // 3B. Pool Age
  if (poolAgeHours !== null && cgTokenEndpoint) {
    if (poolAgeHours < 2) {
      liquidityScore += 14;
      claims.push({
        id: 'claim_pool_age',
        category: 'liquidity',
        severity: 'HIGH',
        pointsDelta: 14,
        title: `Brand-New Pool (${poolAgeHours.toFixed(2)}h Old)`,
        detail: `Pool created at ${primaryPool.poolCreatedAt}. Pools under 2 hours old fall in the highest sniper/rug attrition window.`,
        evidence: [
          makeEv({
            source: 'coingecko_onchain',
            endpoint: cgTokenEndpoint,
            jsonPath: '$.included[0].attributes.pool_created_at',
            observedValue: primaryPool.poolCreatedAt,
            threshold: '>= 24h post-launch survival preferred (< 2h peak rug window)',
            slotOrTimestamp: cgTokenTs,
          }),
        ],
      });
    } else if (poolAgeHours < 24) {
      liquidityScore += 7;
      claims.push({
        id: 'claim_pool_age',
        category: 'liquidity',
        severity: 'MEDIUM',
        pointsDelta: 7,
        title: `Young Pool (${poolAgeHours.toFixed(1)}h Old)`,
        detail: `Pool launched ${poolAgeHours.toFixed(1)} hours ago (${primaryPool.poolCreatedAt}); still in early launch discovery.`,
        evidence: [
          makeEv({
            source: 'coingecko_onchain',
            endpoint: cgTokenEndpoint,
            jsonPath: '$.included[0].attributes.pool_created_at',
            observedValue: primaryPool.poolCreatedAt,
            threshold: '>= 24h preferred',
            slotOrTimestamp: cgTokenTs,
          }),
        ],
      });
    } else {
      const days = (poolAgeHours / 24).toFixed(1);
      claims.push({
        id: 'claim_pool_age',
        category: 'liquidity',
        severity: 'PASS',
        pointsDelta: 0,
        title: `Pool Survived Launch Window (${days} Days Old)`,
        detail: `Primary pool created at ${primaryPool.poolCreatedAt} (${days} days live).`,
        evidence: [
          makeEv({
            source: 'coingecko_onchain',
            endpoint: cgTokenEndpoint,
            jsonPath: '$.included[0].attributes.pool_created_at',
            observedValue: primaryPool.poolCreatedAt,
            threshold: '>= 24h live trading history',
            slotOrTimestamp: cgTokenTs,
          }),
        ],
      });
    }
  }

  // 3C. FDV-to-Liquidity Dislocation
  const fdvUsd = primaryPool?.fdvUsd ?? cgToken?.token?.fdvUsd ?? null;
  const fdvToLiquidityRatio =
    fdvUsd !== null && reserveInUsd !== null && reserveInUsd > 0
      ? Number((fdvUsd / reserveInUsd).toFixed(2))
      : null;

  if (fdvToLiquidityRatio !== null && !isRegulatedOrBlueChip && cgTokenEndpoint) {
    if (fdvToLiquidityRatio > 40) {
      liquidityScore += 10;
      claims.push({
        id: 'claim_fdv_liquidity_ratio',
        category: 'valuation',
        severity: 'HIGH',
        pointsDelta: 10,
        title: `Thin-Book Valuation Dislocation (FDV/LP = ${fdvToLiquidityRatio}x)`,
        detail: `FDV (${fmtUsd(fdvUsd)}) is ${fdvToLiquidityRatio}x pool reserves (${fmtUsd(reserveInUsd)}), meaning small exits can erase valuation rapidly.`,
        evidence: [
          makeEv({
            source: 'coingecko_onchain',
            endpoint: cgTokenEndpoint,
            jsonPath: '$.included[0].attributes.fdv_usd / $.included[0].attributes.reserve_in_usd',
            observedValue: { fdvUsd, reserveInUsd, ratio: fdvToLiquidityRatio },
            threshold: '<= 20x balanced; > 40x fragile valuation',
            slotOrTimestamp: cgTokenTs,
          }),
        ],
      });
    } else if (fdvToLiquidityRatio > 20) {
      liquidityScore += 5;
      claims.push({
        id: 'claim_fdv_liquidity_ratio',
        category: 'valuation',
        severity: 'MEDIUM',
        pointsDelta: 5,
        title: `Elevated FDV-to-Liquidity Ratio (${fdvToLiquidityRatio}x)`,
        detail: `FDV (${fmtUsd(fdvUsd)}) stands at ${fdvToLiquidityRatio}x primary pool liquidity (${fmtUsd(reserveInUsd)}).`,
        evidence: [
          makeEv({
            source: 'coingecko_onchain',
            endpoint: cgTokenEndpoint,
            jsonPath: '$.included[0].attributes.fdv_usd / $.included[0].attributes.reserve_in_usd',
            observedValue: { fdvUsd, reserveInUsd, ratio: fdvToLiquidityRatio },
            threshold: '<= 20x balanced',
            slotOrTimestamp: cgTokenTs,
          }),
        ],
      });
    }
  }

  // =========================================================================
  // PILLAR 4: MARKET MICROSTRUCTURE, WASH-BOTS & HONEYPOT SIGNALS
  // =========================================================================
  const whyDidItMove = buildWhyDidItMove({ primaryPool, cgToken, makeEv, poolAgeHours });

  if (primaryPool && cgTokenEndpoint) {
    const h24 = primaryPool.priceChangePct?.h24;
    const h6 = primaryPool.priceChangePct?.h6;
    const h1 = primaryPool.priceChangePct?.h1;
    const { avgTradeUsd24h, totalTx24h, buyShare1hPct, totalTx1h } = whyDidItMove.metrics;

    if ((h24 !== null && h24 <= -60) || (h6 !== null && h6 <= -60)) {
      microstructureScore += 14;
      claims.push({
        id: 'claim_severe_drawdown',
        category: 'market_activity',
        severity: 'HIGH',
        pointsDelta: 14,
        title: `Severe Post-Launch Drawdown (24h ${fmtPct(h24)}, 6h ${fmtPct(h6)})`,
        detail: `Price collapsed over 60% in the recent window, consistent with insider exit or liquidity unwind.`,
        evidence: [
          makeEv({
            source: 'coingecko_onchain',
            endpoint: cgTokenEndpoint,
            jsonPath: '$.included[0].attributes.price_change_percentage',
            observedValue: { h1, h6, h24 },
            threshold: 'drawdown <= -60% signals capitulation / dump',
            slotOrTimestamp: cgTokenTs,
          }),
        ],
      });
    } else if (h1 !== null && h1 <= -25) {
      microstructureScore += 8;
      claims.push({
        id: 'claim_acute_dump_1h',
        category: 'market_activity',
        severity: 'MEDIUM',
        pointsDelta: 8,
        title: `Acute 1h Sell-Off (${fmtPct(h1)})`,
        detail: `Token dropped ${fmtPct(h1)} over the past hour.`,
        evidence: [
          makeEv({
            source: 'coingecko_onchain',
            endpoint: cgTokenEndpoint,
            jsonPath: '$.included[0].attributes.price_change_percentage.h1',
            observedValue: h1,
            threshold: '> -25% 1h stability band',
            slotOrTimestamp: cgTokenTs,
          }),
        ],
      });
    }

    if (avgTradeUsd24h !== null && avgTradeUsd24h < 10 && totalTx24h >= 500) {
      microstructureScore += 12;
      claims.push({
        id: 'claim_wash_bot_churn',
        category: 'market_activity',
        severity: 'HIGH',
        pointsDelta: 12,
        title: `Suspected Micro-Trade Volume Bot (Avg Trade ${fmtUsd(avgTradeUsd24h)})`,
        detail: `${totalTx24h.toLocaleString()} swaps in 24h produced only ${fmtUsd(primaryPool.volumeUsd?.h24)} volume (${fmtUsd(avgTradeUsd24h)}/swap), a hallmark of rank-gaming volume bots.`,
        evidence: [
          makeEv({
            source: 'coingecko_onchain',
            endpoint: cgTokenEndpoint,
            jsonPath: '$.included[0].attributes.volume_usd.h24 / $.included[0].attributes.transactions.h24',
            observedValue: {
              volume24hUsd: primaryPool.volumeUsd?.h24,
              totalTx24h,
              avgTradeUsd24h,
            },
            threshold: 'avgTradeUsd >= $10 when tx24h >= 500',
            slotOrTimestamp: cgTokenTs,
          }),
        ],
      });
    }

    if (buyShare1hPct !== null && buyShare1hPct <= 30 && totalTx1h >= 20) {
      microstructureScore += 7;
      claims.push({
        id: 'claim_sell_imbalance',
        category: 'market_activity',
        severity: 'MEDIUM',
        pointsDelta: 7,
        title: `Heavy 1h Sell-Side Order Imbalance (${(100 - buyShare1hPct).toFixed(1)}% Sells)`,
        detail: `Over 70% of swaps in the last hour (${primaryPool.transactions.h1.sells} sells vs ${primaryPool.transactions.h1.buys} buys) were sell orders.`,
        evidence: [
          makeEv({
            source: 'coingecko_onchain',
            endpoint: cgTokenEndpoint,
            jsonPath: '$.included[0].attributes.transactions.h1',
            observedValue: primaryPool.transactions.h1,
            threshold: 'sell share < 70% (min 20 tx)',
            slotOrTimestamp: cgTokenTs,
          }),
        ],
      });
    }
  }

  // 4B. CoinGecko Honeypot & Directory Verification
  if (cgInfo?.info?.isHoneypot === 'yes' && cgInfoEndpoint) {
    microstructureScore += 40;
    hardFloorScore = Math.max(hardFloorScore, 85);
    claims.push({
      id: 'claim_honeypot_flag',
      category: 'market_activity',
      severity: 'CRITICAL',
      pointsDelta: 40,
      title: 'CoinGecko Onchain Honeypot Flag Triggered',
      detail: 'CoinGecko Onchain security scanner marked this token as a honeypot (sells blocked or failing).',
      evidence: [
        makeEv({
          source: 'coingecko_onchain',
          endpoint: cgInfoEndpoint,
          jsonPath: '$.data.attributes.is_honeypot',
          observedValue: cgInfo.info.isHoneypot,
          threshold: 'must not be yes',
          slotOrTimestamp: cgInfoTs,
        }),
      ],
    });
  }

  let directoryCredit = 0;
  if (coingeckoCoinId && (cgTokenEndpoint || cgInfoEndpoint)) {
    const gtScore = cgInfo?.info?.gtScore ?? null;
    if (gtScore !== null && gtScore >= 70) {
      directoryCredit = -6;
    } else {
      directoryCredit = -3;
    }
    const evList = [
      makeEv({
        source: 'coingecko_onchain',
        endpoint: cgTokenEndpoint || cgInfoEndpoint,
        jsonPath: '$.data.attributes.coingecko_coin_id',
        observedValue: coingeckoCoinId,
        threshold: 'non-null confirms main CoinGecko directory listing',
        slotOrTimestamp: cgTokenEndpoint ? cgTokenTs : cgInfoTs,
      }),
    ];
    if (gtScore !== null && cgInfoEndpoint) {
      evList.push(
        makeEv({
          source: 'coingecko_onchain',
          endpoint: cgInfoEndpoint,
          jsonPath: '$.data.attributes.gt_score',
          observedValue: Number(gtScore.toFixed(2)),
          threshold: '>= 70 strong CoinGecko Terminal trust score',
          slotOrTimestamp: cgInfoTs,
        })
      );
    }
    claims.push({
      id: 'claim_coingecko_directory',
      category: 'directory',
      severity: 'PASS',
      pointsDelta: directoryCredit,
      title: `Listed on CoinGecko Main Directory (${coingeckoCoinId})`,
      detail: `Token passed CoinGecko directory listing${marketCapRank ? ` (Market Cap Rank #${marketCapRank})` : ''}${gtScore !== null ? ` with GT Score ${gtScore.toFixed(1)}/100` : ''}.`,
      evidence: evList,
    });
  } else if (cgInfo?.info?.gtScore !== null && cgInfo?.info?.gtScore !== undefined && cgInfoEndpoint) {
    const gtScore = cgInfo.info.gtScore;
    claims.push({
      id: 'claim_gt_score',
      category: 'directory',
      severity: gtScore < 45 ? 'MEDIUM' : 'INFO',
      pointsDelta: gtScore < 45 ? 6 : 0,
      title: `Unlisted Long-Tail Token (GT Score ${gtScore.toFixed(1)}/100)`,
      detail: `Not yet listed on the main CoinGecko directory; GeckoTerminal composite score is ${gtScore.toFixed(1)}/100.`,
      evidence: [
        makeEv({
          source: 'coingecko_onchain',
          endpoint: cgInfoEndpoint,
          jsonPath: '$.data.attributes.gt_score',
          observedValue: Number(gtScore.toFixed(2)),
          threshold: '>= 45 baseline long-tail health',
          slotOrTimestamp: cgInfoTs,
        }),
      ],
    });
    if (gtScore < 45) microstructureScore += 6;
  }

  // Final Risk Score & Grounded Verdict
  const rawScore = authorityScore + holderScore + liquidityScore + microstructureScore + directoryCredit;
  const riskScore = Math.max(0, Math.min(100, Math.round(Math.max(rawScore, hardFloorScore))));

  let verdict = 'SAFE';
  if (riskScore >= 75) verdict = 'CRITICAL_RUG';
  else if (riskScore >= 50) verdict = 'HIGH_RISK';
  else if (riskScore >= 25) verdict = 'CAUTION';

  const tokenName =
    cgToken?.token?.name ||
    cgInfo?.info?.name ||
    primaryPool?.baseToken?.name ||
    solanaMint?.extensionFlags?.onchainName ||
    'Unknown Solana Mint';

  const tokenSymbol =
    cgToken?.token?.symbol ||
    cgInfo?.info?.symbol ||
    primaryPool?.baseToken?.symbol ||
    solanaMint?.extensionFlags?.onchainSymbol ||
    mint.slice(0, 6);

  const criticalCount = claims.filter((c) => c.severity === 'CRITICAL').length;
  const highCount = claims.filter((c) => c.severity === 'HIGH').length;
  const passCount = claims.filter((c) => c.severity === 'PASS').length;

  const summary =
    verdict === 'CRITICAL_RUG'
      ? `${tokenSymbol} scored ${riskScore}/100 (${criticalCount} critical, ${highCount} high risk flags) — do not trade without explicit override.`
      : verdict === 'HIGH_RISK'
        ? `${tokenSymbol} scored ${riskScore}/100 with ${highCount + criticalCount} elevated risk signals across liquidity, concentration, or authorities.`
        : verdict === 'CAUTION'
          ? `${tokenSymbol} scored ${riskScore}/100 (${passCount} checks passed) — long-tail volatility or liquidity constraints warrant tight sizing.`
          : `${tokenSymbol} scored ${riskScore}/100 (${passCount} verified passes) with clean on-chain profile and deep CoinGecko liquidity.`;

  const actionDraft =
    verdict === 'CRITICAL_RUG'
      ? {
          policy: 'BLOCK_SWAP',
          headline: 'Block Execution — Critical Rug/Backdoor Exposure',
          maxPositionPct: 0,
          maxSlippageBps: 0,
          sentinelSuggestedRules: {
            minLiquidityUsd: Math.max(5000, Math.round((reserveInUsd || 5000) * 0.7)),
            maxPriceDrop1hPct: -15,
            maxRiskScore: 70,
            alertOnAuthorityChange: true,
          },
          rationale: 'Automated pre-trade guardrail recommends blocking swap execution due to critical on-chain or liquidity risk.',
        }
      : verdict === 'HIGH_RISK'
        ? {
            policy: 'RESTRICT_MICRO_SIZE',
            headline: 'Cap Exposure <= 0.5% Portfolio & Enable Sentinel Watch',
            maxPositionPct: 0.5,
            maxSlippageBps: 150,
            sentinelSuggestedRules: {
              minLiquidityUsd: Math.max(5000, Math.round((reserveInUsd || 15000) * 0.65)),
              maxPriceDrop1hPct: -20,
              maxRiskScore: 65,
              alertOnAuthorityChange: true,
            },
            rationale: 'Thin liquidity or elevated concentration demands strict size caps and active liquidity-drain monitoring.',
          }
        : verdict === 'CAUTION'
          ? {
              policy: 'ALLOW_WITH_GUARDRAILS',
              headline: 'Allow Controlled Position <= 2% With Sentinel Alerts',
              maxPositionPct: 2,
              maxSlippageBps: 100,
              sentinelSuggestedRules: {
                minLiquidityUsd: Math.max(10000, Math.round((reserveInUsd || 30000) * 0.6)),
                maxPriceDrop1hPct: -20,
                maxRiskScore: 55,
                alertOnAuthorityChange: true,
              },
              rationale: 'On-chain permissions are mostly clean, but long-tail depth/age warrants automated drawdown alerts.',
            }
          : {
              policy: 'ALLOW_STANDARD',
              headline: 'Cleared for Standard Execution With Baseline Monitoring',
              maxPositionPct: 5,
              maxSlippageBps: 50,
              sentinelSuggestedRules: {
                minLiquidityUsd: Math.max(25000, Math.round((reserveInUsd || 100000) * 0.5)),
                maxPriceDrop1hPct: -15,
                maxRiskScore: 45,
                alertOnAuthorityChange: true,
              },
              rationale: 'Strong liquidity depth and clean verification metrics support standard trade sizing.',
            };

  const sourcesUsed = Array.from(
    new Set([
      ...claims.flatMap((c) => c.evidence.map((e) => e.source)),
      ...whyDidItMove.drivers.flatMap((d) => d.evidence.map((e) => e.source)),
    ])
  );

  const totalEvidenceCitations =
    claims.reduce((sum, c) => sum + c.evidence.length, 0) +
    whyDidItMove.drivers.reduce((sum, d) => sum + d.evidence.length, 0);

  const report = {
    schemaVersion: REPORT_SCHEMA_VERSION,
    generatedAtUtc,
    mint,
    poolAddress,
    verdict,
    riskScore,
    summary,
    pillarScores: {
      authorityAndExtensions: authorityScore,
      holderConcentration: holderScore,
      liquidityAndValuation: liquidityScore,
      marketMicrostructure: microstructureScore,
      directoryCredit,
    },
    token: {
      address: mint,
      name: tokenName,
      symbol: tokenSymbol,
      decimals: solanaMint?.decimals ?? cgToken?.token?.decimals ?? null,
      imageUrl: cgToken?.token?.imageUrl || cgInfo?.info?.imageUrl || primaryPool?.baseToken?.imageUrl || null,
      tokenStandard: solanaMint?.tokenStandard || 'Unknown',
      programName: solanaMint?.programName || null,
      supplyRaw: solanaMint?.supplyRaw ?? cgToken?.token?.totalSupply ?? null,
      supplyUi: solanaMint?.supplyUi ?? cgToken?.token?.normalizedTotalSupply ?? null,
      priceUsd: primaryPool?.baseTokenPriceUsd ?? cgToken?.token?.priceUsd ?? null,
      fdvUsd,
      marketCapUsd: primaryPool?.marketCapUsd ?? cgToken?.token?.marketCapUsd ?? null,
      coingeckoCoinId,
      marketCapRank,
      gtScore: cgInfo?.info?.gtScore ?? null,
      gtScoreDetails: cgInfo?.info?.gtScoreDetails || null,
      gtVerified: Boolean(cgInfo?.info?.gtVerified),
      categories: cgInfo?.info?.categories || cgDirectory?.metadata?.categories || [],
      websites: cgInfo?.info?.websites || [],
      twitterHandle: cgInfo?.info?.twitterHandle || null,
      telegramHandle: cgInfo?.info?.telegramHandle || null,
      launchpadDetails: cgInfo?.info?.launchpadDetails || null,
    },
    market: {
      poolAddress,
      poolName: primaryPool?.name || null,
      dexId: primaryPool?.dexId || null,
      dexName: primaryPool?.dexName || null,
      poolCreatedAt: primaryPool?.poolCreatedAt || null,
      poolAgeHours,
      reserveInUsd,
      totalReserveInUsd,
      fdvToLiquidityRatio,
      priceChangePct: primaryPool?.priceChangePct || null,
      volumeUsd: primaryPool?.volumeUsd || null,
      transactions: primaryPool?.transactions || null,
      topPoolsCount: cgToken?.topPools?.length ?? (primaryPool ? 1 : 0),
    },
    onchain: {
      exists: Boolean(solanaMint?.exists),
      isMint: Boolean(solanaMint?.isMint),
      solanaSlot: solanaMint?.solanaSlot ?? null,
      fetchedAtUtc: solanaMint?.fetchedAtUtc ?? null,
      endpoint: solEndpoint,
      ownerProgram: solanaMint?.ownerProgram ?? null,
      tokenStandard: solanaMint?.tokenStandard ?? null,
      mintAuthority: solanaMint?.mintAuthority ?? null,
      freezeAuthority: solanaMint?.freezeAuthority ?? null,
      extensions: solanaMint?.extensions || [],
      extensionFlags: solanaMint?.extensionFlags || null,
      largestAccountsStatus: largestAccounts?.status || 'not_requested',
      largestAccountsRpcError: largestAccounts?.rpcErrorMessage || null,
      largestAccountsMetrics: rpcTopMetrics,
      topAccounts: largestAccounts?.accounts || [],
      coingeckoHolders: cgHolders,
      developerAddress: cgInfo?.info?.developerAddress || null,
      developerHoldingPct: devHoldingPct,
    },
    claims,
    whyDidItMove,
    actionDraft,
    rawAnchors: {
      solanaSlot: solanaMint?.solanaSlot ?? null,
      solanaFetchedAtUtc: solanaMint?.fetchedAtUtc ?? null,
      solanaEndpoint: solEndpoint,
      coingeckoMode: cgToken?.mode || cgInfo?.mode || 'unknown',
      coingeckoTokenEndpoint: cgTokenEndpoint,
      coingeckoTokenFetchedAtUtc: cgToken?.fetchedAtUtc ?? null,
      coingeckoInfoEndpoint: cgInfoEndpoint,
      coingeckoInfoFetchedAtUtc: cgInfo?.fetchedAtUtc ?? null,
      coingeckoDirectoryEndpoint: cgDirectory?.endpoint ?? null,
    },
    provenance: {
      totalClaims: claims.length,
      totalDrivers: whyDidItMove.drivers.length,
      totalEvidenceCitations,
      sourcesUsed,
      zeroHallucinationVerified: true,
    },
  };

  report.evidenceDigest = computeEvidenceDigest(report);

  // Enforce zero-hallucination invariant before returning
  const verification = verifyEvidenceDigest(report);
  if (!verification.valid) {
    throw new Error(`Grounded report invariant failed: ${verification.ungroundedItems.join('; ')}`);
  }

  return report;
}

export class TailGuardAgent {
  constructor({ coingecko, solanaRpc }) {
    this.coingecko = coingecko;
    this.solanaRpc = solanaRpc;
  }

  async resolveAddress(inputAddress, { forceRefresh = false } = {}) {
    const cleaned = String(inputAddress || '').trim();
    if (!isValidSolanaAddress(cleaned)) {
      const err = new Error('Invalid Solana Base58 mint or pool address');
      err.status = 400;
      throw err;
    }

    // 1. Check Solana RPC first — fast & authoritative for SPL Token / Token-2022 mints
    const mintCheck = await this.solanaRpc.getMintAccountInfo(cleaned, { forceRefresh });
    if (mintCheck.exists && mintCheck.isMint) {
      return {
        resolvedFrom: 'mint',
        mint: cleaned,
        solanaMint: mintCheck,
        preferredPool: null,
      };
    }

    // 2. If not a mint, check if user pasted a Solana DEX Pool address on CoinGecko Onchain
    try {
      const poolLookup = await this.coingecko.getPoolDetail(cleaned, { forceRefresh });
      if (poolLookup.found && poolLookup.pool?.baseToken?.address) {
        const resolvedMint = poolLookup.pool.baseToken.address;
        const resolvedSolanaMint = await this.solanaRpc.getMintAccountInfo(resolvedMint, { forceRefresh });
        return {
          resolvedFrom: 'pool',
          inputPoolAddress: cleaned,
          mint: resolvedMint,
          solanaMint: resolvedSolanaMint,
          preferredPool: poolLookup.pool,
        };
      }
    } catch {
      // Fall through cleanly
    }

    const err = new Error(
      mintCheck.exists
        ? `Address ${cleaned} exists on Solana (${mintCheck.accountType}), but is neither an SPL Token mint nor an indexed DEX pool.`
        : `Solana address ${cleaned} was not found on-chain as a token mint or indexed DEX pool.`
    );
    err.status = 404;
    throw err;
  }

  async auditSolanaToken(inputAddress, { forceRefresh = false } = {}) {
    const resolved = await this.resolveAddress(inputAddress, { forceRefresh });
    const { mint, solanaMint, preferredPool } = resolved;

    // Fetch CoinGecko token + pools AND token info (pacer guarantees safe spacing without 429)
    const cgToken = await this.coingecko.getTokenWithPools(mint, { forceRefresh });
    const cgInfo = await this.coingecko.getTokenInfo(mint, { forceRefresh }).catch(() => ({
      found: false,
      endpoint: null,
      source: 'coingecko_onchain',
      fetchedAtUtc: new Date().toISOString(),
      info: null,
    }));

    const knownPoolAddresses = [
      preferredPool?.poolAddress,
      ...(cgToken?.topPools || []).map((p) => p.poolAddress),
    ].filter(Boolean);

    // Parallel: Solana largest accounts + optional CoinGecko main directory metadata (only when listed)
    const coingeckoCoinId =
      cgToken?.token?.coingeckoCoinId ||
      cgInfo?.info?.coingeckoCoinId ||
      preferredPool?.baseToken?.coingeckoCoinId ||
      null;

    const [largestAccounts, cgDirectory] = await Promise.all([
      this.solanaRpc.getTokenLargestAccounts(mint, {
        knownPoolAddresses,
        supplyRaw: solanaMint?.supplyRaw,
        forceRefresh,
      }),
      coingeckoCoinId
        ? this.coingecko.getCoinGeckoDirectoryMetadata(coingeckoCoinId, { forceRefresh })
        : Promise.resolve({
            listed: false,
            endpoint: null,
            source: 'coingecko_directory',
            fetchedAtUtc: new Date().toISOString(),
            metadata: null,
          }),
    ]);

    const report = buildEvidenceReport({
      mint,
      solanaMint,
      largestAccounts,
      cgToken,
      cgInfo,
      cgDirectory,
      preferredPool,
    });

    if (resolved.resolvedFrom === 'pool') {
      report.resolvedFromPoolAddress = resolved.inputPoolAddress;
    }

    return report;
  }
}
