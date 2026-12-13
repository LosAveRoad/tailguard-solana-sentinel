import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ShieldCheck,
  ShieldAlert,
  FileCode2,
  ChevronDown,
  Copy,
  Check,
  RefreshCw,
  BellPlus,
  Fingerprint,
  Activity,
  Lock,
  Unlock,
  Layers,
  Loader2,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import {
  formatUsd,
  formatPrice,
  formatPct,
  shortAddr,
  verdictStyles,
  severityStyles,
} from '../format.js';

function RiskGauge({ score, verdict }) {
  const safeScore = Math.max(0, Math.min(100, Number(score) || 0));
  const styles = verdictStyles(verdict);
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (safeScore / 100) * circumference;

  return (
    <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
      <svg className="h-28 w-28 -rotate-90" viewBox="0 0 104 104" aria-hidden="true">
        <circle
          cx="52"
          cy="52"
          r={radius}
          fill="none"
          stroke="#232736"
          strokeWidth="9"
        />
        <motion.circle
          cx="52"
          cy="52"
          r={radius}
          fill="none"
          stroke={styles.ring}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-2xl font-extrabold text-white">{safeScore}</span>
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">/ 100</span>
      </div>
    </div>
  );
}

function EvidenceDrawer({ evidence, evidenceDigest }) {
  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.22 }}
      className="overflow-hidden"
    >
      <div className="mt-3 space-y-2.5 rounded-2xl border border-[#272b3a] bg-[#0c0d11] p-3.5 text-xs">
        {evidence.map((ev) => (
          <div
            key={ev.id}
            className="rounded-xl border border-white/[0.06] bg-[#14161e] p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-indigo-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-300">
                {ev.source}
              </span>
              <span className="font-mono text-[11px] text-slate-400">
                {ev.slotOrTimestamp}
              </span>
            </div>

            <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Endpoint
                </div>
                <div className="mt-0.5 break-all font-mono text-[11px] text-slate-300">
                  {ev.endpoint}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  JSONPath
                </div>
                <div className="mt-0.5 break-all font-mono text-[11px] text-violet-300">
                  {ev.jsonPath}
                </div>
              </div>
            </div>

            <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Observed Raw Value
                </div>
                <pre className="obsidian-scroll mt-1 max-h-28 overflow-auto rounded-lg bg-[#0c0d11] p-2 font-mono text-[11px] text-emerald-300">
                  {JSON.stringify(ev.observedValue, null, 2)}
                </pre>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Rule Threshold
                </div>
                <div className="mt-1 rounded-lg bg-[#0c0d11] p-2 font-mono text-[11px] text-slate-300">
                  {ev.threshold}
                </div>
              </div>
            </div>
          </div>
        ))}

        {evidenceDigest && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2 font-mono text-[10px] text-slate-400">
            <span>Anchored SHA-256 Digest</span>
            <span className="break-all text-slate-300">{evidenceDigest}</span>
          </div>
        )}
      </div>
    </motion.div>
  );
}

export default function ObsidianAuditConsole({
  report,
  loading,
  error,
  onReAudit,
  onVerifyDigest,
  verification,
  verifying,
  onQuickWatch,
  watchingBusy,
}) {
  const [expandedIds, setExpandedIds] = useState({});
  const [copiedField, setCopiedField] = useState(null);
  const [consoleTab, setConsoleTab] = useState('claims');

  useEffect(() => {
    setExpandedIds({});
  }, [report?.evidenceDigest]);

  const toggleEvidence = (id) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCopy = (label, value) => {
    if (!value) return;
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedField(label);
    setTimeout(() => setCopiedField(null), 1600);
  };

  const styles = verdictStyles(report?.verdict || 'CAUTION');

  return (
    <section id="console" className="scroll-mt-20 mx-auto max-w-7xl px-4 pb-10 sm:px-6 lg:px-8">
      <div className="rounded-[32px] border border-[#222634] bg-[#0c0d11] p-5 text-white shadow-[0_24px_60px_-20px_rgba(12,13,17,0.45)] sm:p-8">
        {/* Top Console Label */}
        <div className="flex flex-col gap-3 border-b border-white/[0.07] pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 min-w-0">
            {report?.token?.imageUrl ? (
              <img
                src={report.token.imageUrl}
                alt={report.token.symbol || 'token'}
                className="h-11 w-11 shrink-0 rounded-2xl border border-white/10 object-cover"
              />
            ) : (
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#1c1f2b] text-indigo-400">
                <ShieldCheck className="h-6 w-6" />
              </div>
            )}

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-lg font-extrabold tracking-tight text-white sm:text-xl">
                  {report ? `${report.token?.name || report.token?.symbol} (${report.token?.symbol})` : 'Zero-Hallucination Evidence Console'}
                </h2>
                {report?.onchain?.tokenStandard && (
                  <span className="rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-indigo-300">
                    {report.onchain.tokenStandard}
                  </span>
                )}
                {report?.onchain?.solanaSlot && (
                  <span className="rounded-full border border-white/10 bg-[#14161e] px-2.5 py-0.5 font-mono text-[11px] text-slate-300">
                    Slot #{report.onchain.solanaSlot.toLocaleString()}
                  </span>
                )}
              </div>

              {report && (
                <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-xs text-slate-400">
                  <button
                    type="button"
                    onClick={() => handleCopy('mint', report.mint)}
                    className="inline-flex items-center gap-1 hover:text-white"
                  >
                    <span>{shortAddr(report.mint, 10, 6)}</span>
                    {copiedField === 'mint' ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </button>
                  {report.market?.dexName && (
                    <>
                      <span>·</span>
                      <span>{report.market.dexName}</span>
                    </>
                  )}
                  {report.token?.priceUsd !== null && (
                    <>
                      <span>·</span>
                      <span className="text-white">{formatPrice(report.token.priceUsd)}</span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {report && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onQuickWatch(report)}
                disabled={watchingBusy}
                className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
              >
                {watchingBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BellPlus className="h-3.5 w-3.5" />}
                <span>Watch in Sentinel</span>
              </button>
              <button
                type="button"
                onClick={() => onReAudit(report.mint)}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#14161e] px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-[#1c1f2b] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Re-Audit</span>
              </button>
            </div>
          )}
        </div>

        {/* Loading / Error State */}
        {error && (
          <div className="mt-5 flex items-center gap-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {loading && !report && (
          <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
            {[0, 1, 2].map((n) => (
              <div key={n} className="h-44 animate-pulse rounded-3xl bg-[#14161e]" />
            ))}
          </div>
        )}

        {report && (
          <>
            {/* Top 3-Column Obsidian Telemetry Grid */}
            <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
              {/* Card 1: Grounded Verdict & Risk Score */}
              <div className="flex flex-col justify-between rounded-3xl border border-white/[0.07] bg-[#14161e] p-5">
                <div className="flex items-center gap-4">
                  <RiskGauge score={report.riskScore} verdict={report.verdict} />
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Grounded Verdict
                    </div>
                    <span
                      className={`mt-1.5 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs font-bold ${styles.badge}`}
                    >
                      {report.verdict === 'SAFE' ? (
                        <ShieldCheck className="h-3.5 w-3.5" />
                      ) : (
                        <ShieldAlert className="h-3.5 w-3.5" />
                      )}
                      {styles.label}
                    </span>
                    <p className="mt-2 text-xs leading-relaxed text-slate-300">
                      {report.summary}
                    </p>
                  </div>
                </div>

                {report.actionDraft && (
                  <div className="mt-4 rounded-2xl border border-white/[0.06] bg-[#0c0d11] px-3.5 py-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono font-semibold text-indigo-300">
                        {report.actionDraft.policy}
                      </span>
                      <span className="font-mono text-slate-400">
                        Max Size {report.actionDraft.maxPositionPct}% · Slip {report.actionDraft.maxSlippageBps}bps
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Card 2: Solana On-Chain Permissions & Market Snapshot */}
              <div className="flex flex-col justify-between rounded-3xl border border-white/[0.07] bg-[#14161e] p-5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Solana Mainnet & Market Check
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <div className="rounded-2xl bg-[#0c0d11] p-3">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                      {report.onchain?.mintAuthority ? (
                        <Unlock className="h-3.5 w-3.5 text-rose-400" />
                      ) : (
                        <Lock className="h-3.5 w-3.5 text-emerald-400" />
                      )}
                      <span>Mint Auth</span>
                    </div>
                    <div
                      className={`mt-1 font-mono text-xs font-bold ${
                        report.onchain?.mintAuthority ? 'text-amber-300' : 'text-emerald-400'
                      }`}
                    >
                      {report.onchain?.mintAuthority ? shortAddr(report.onchain.mintAuthority, 5, 4) : 'Renounced'}
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[#0c0d11] p-3">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                      {report.onchain?.freezeAuthority ? (
                        <Unlock className="h-3.5 w-3.5 text-rose-400" />
                      ) : (
                        <Lock className="h-3.5 w-3.5 text-emerald-400" />
                      )}
                      <span>Freeze Auth</span>
                    </div>
                    <div
                      className={`mt-1 font-mono text-xs font-bold ${
                        report.onchain?.freezeAuthority ? 'text-amber-300' : 'text-emerald-400'
                      }`}
                    >
                      {report.onchain?.freezeAuthority ? shortAddr(report.onchain.freezeAuthority, 5, 4) : 'Renounced'}
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[#0c0d11] p-3">
                    <div className="text-[11px] text-slate-400">Pool Liquidity</div>
                    <div className="mt-1 font-mono text-xs font-bold text-white">
                      {formatUsd(report.market?.reserveInUsd)}
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[#0c0d11] p-3">
                    <div className="text-[11px] text-slate-400">Top-10 Share</div>
                    <div className="mt-1 font-mono text-xs font-bold text-white">
                      {report.onchain?.largestAccountsMetrics?.nonLpTop10Pct !== undefined &&
                      report.onchain?.largestAccountsMetrics?.nonLpTop10Pct !== null
                        ? `${report.onchain.largestAccountsMetrics.nonLpTop10Pct.toFixed(1)}% (Non-LP)`
                        : report.onchain?.coingeckoHolders?.top10Pct !== undefined &&
                            report.onchain?.coingeckoHolders?.top10Pct !== null
                          ? `${report.onchain.coingeckoHolders.top10Pct.toFixed(1)}%`
                          : 'Unindexed'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Card 3: SHA-256 Cryptographic Evidence Digest */}
              <div className="flex flex-col justify-between rounded-3xl border border-white/[0.07] bg-[#14161e] p-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <Fingerprint className="h-3.5 w-3.5 text-violet-400" />
                      SHA-256 Evidence Digest
                    </span>
                    <span className="shrink-0 whitespace-nowrap rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                      {report.provenance?.totalEvidenceCitations} citations
                    </span>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl bg-[#0c0d11] px-3 py-2.5">
                    <span className="truncate font-mono text-xs text-violet-300">
                      {report.evidenceDigest}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy('digest', report.evidenceDigest)}
                      aria-label="Copy SHA-256 evidence digest"
                      className="shrink-0 text-slate-400 hover:text-white"
                    >
                      {copiedField === 'digest' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>

                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {(report.provenance?.sourcesUsed || []).map((src) => (
                      <span
                        key={src}
                        className="rounded-md border border-white/[0.08] bg-[#0c0d11] px-2 py-0.5 font-mono text-[10px] text-slate-300"
                      >
                        {src}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onVerifyDigest(report)}
                    disabled={verifying}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-[#121316] transition hover:bg-slate-200 disabled:opacity-50"
                  >
                    {verifying ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    <span>Verify Digest</span>
                  </button>

                  {verification && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold ${
                        verification.valid
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {verification.valid
                        ? `Verified · ${verification.claimCount}/${verification.claimCount} grounded`
                        : 'Digest Mismatch'}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Segmented Tab Bar inside Obsidian Console */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-full border border-white/[0.08] bg-[#14161e] p-1">
                {[
                  { id: 'claims', label: `Evidence Chain (${report.claims?.length || 0})`, icon: Layers },
                  { id: 'movement', label: 'Why Did It Move', icon: Activity },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = consoleTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setConsoleTab(tab.id)}
                      className={`relative inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                        active ? 'text-[#121316]' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="console-tab-pill"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-full bg-white"
                        />
                      )}
                      <Icon className="relative z-10 h-3.5 w-3.5" />
                      <span className="relative z-10">{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <span className="font-mono text-[11px] text-slate-400">
                Click &ldquo;Inspect Evidence&rdquo; on any claim to audit raw API &amp; RPC proof.
              </span>
            </div>

            {/* Tab 1: Grounded Claims List */}
            {consoleTab === 'claims' && (
              <div className="mt-4 space-y-2.5">
                {(report.claims || []).map((claim) => {
                  const isOpen = Boolean(expandedIds[claim.id]);
                  return (
                    <div
                      key={claim.id}
                      className="rounded-2xl border border-white/[0.07] bg-[#14161e] p-4 transition hover:border-white/[0.14]"
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold ${severityStyles(
                                claim.severity
                              )}`}
                            >
                              {claim.severity}
                            </span>
                            <span className="font-mono text-[11px] text-slate-400">
                              {claim.pointsDelta > 0
                                ? `+${claim.pointsDelta} risk`
                                : claim.pointsDelta < 0
                                  ? `${claim.pointsDelta} credit`
                                  : '0 pts'}
                            </span>
                            <h3 className="text-sm font-bold text-white">{claim.title}</h3>
                          </div>
                          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                            {claim.detail}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleEvidence(claim.id)}
                          aria-expanded={isOpen}
                          className={`inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                            isOpen
                              ? 'border-indigo-400/50 bg-indigo-500/20 text-indigo-200'
                              : 'border-white/10 bg-[#1c1f2b] text-slate-200 hover:border-indigo-400/40 hover:text-white'
                          }`}
                        >
                          <FileCode2 className="h-3.5 w-3.5" />
                          <span>Inspect Evidence ({claim.evidence?.length || 0})</span>
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                          />
                        </button>
                      </div>

                      <AnimatePresence initial={false}>
                        {isOpen && (
                          <EvidenceDrawer
                            evidence={claim.evidence || []}
                            evidenceDigest={report.evidenceDigest}
                          />
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Tab 2: Why Did It Move Attribution */}
            {consoleTab === 'movement' && report.whyDidItMove && (
              <div className="mt-4 space-y-3">
                <div className="rounded-2xl border border-white/[0.07] bg-[#14161e] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-full border border-violet-400/30 bg-violet-500/15 px-3 py-0.5 font-mono text-[11px] font-bold text-violet-300">
                      {report.whyDidItMove.regime}
                    </span>
                    <div className="flex flex-wrap gap-3 font-mono text-xs text-slate-300">
                      <span>5m: {formatPct(report.whyDidItMove.metrics?.priceChangePct?.m5)}</span>
                      <span>1h: {formatPct(report.whyDidItMove.metrics?.priceChangePct?.h1)}</span>
                      <span>6h: {formatPct(report.whyDidItMove.metrics?.priceChangePct?.h6)}</span>
                      <span>24h: {formatPct(report.whyDidItMove.metrics?.priceChangePct?.h24)}</span>
                    </div>
                  </div>
                  <h3 className="mt-3 text-base font-bold text-white">
                    {report.whyDidItMove.headline}
                  </h3>
                  <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="rounded-xl bg-[#0c0d11] p-3">
                      <div className="text-[10px] uppercase text-slate-500">1h Buy Share</div>
                      <div className="mt-1 font-mono text-sm font-bold text-white">
                        {report.whyDidItMove.metrics?.buyShare1hPct !== null &&
                        report.whyDidItMove.metrics?.buyShare1hPct !== undefined
                          ? `${report.whyDidItMove.metrics.buyShare1hPct}%`
                          : '—'}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#0c0d11] p-3">
                      <div className="text-[10px] uppercase text-slate-500">24h Turnover</div>
                      <div className="mt-1 font-mono text-sm font-bold text-white">
                        {report.whyDidItMove.metrics?.turnover24h !== null &&
                        report.whyDidItMove.metrics?.turnover24h !== undefined
                          ? `${report.whyDidItMove.metrics.turnover24h}x`
                          : '—'}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#0c0d11] p-3">
                      <div className="text-[10px] uppercase text-slate-500">Avg Trade (24h)</div>
                      <div className="mt-1 font-mono text-sm font-bold text-white">
                        {formatUsd(report.whyDidItMove.metrics?.avgTradeUsd24h)}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#0c0d11] p-3">
                      <div className="text-[10px] uppercase text-slate-500">24h Swaps</div>
                      <div className="mt-1 font-mono text-sm font-bold text-white">
                        {report.whyDidItMove.metrics?.totalTx24h?.toLocaleString() || '—'}
                      </div>
                    </div>
                  </div>
                </div>

                {(report.whyDidItMove.drivers || []).map((driver) => {
                  const isOpen = Boolean(expandedIds[driver.id]);
                  return (
                    <div
                      key={driver.id}
                      className="rounded-2xl border border-white/[0.07] bg-[#14161e] p-4"
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <span className="rounded-md bg-white/[0.07] px-2 py-0.5 font-mono text-[10px] font-bold text-slate-200">
                            {driver.signal}
                          </span>
                          <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                            {driver.explanation}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleEvidence(driver.id)}
                          className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border border-white/10 bg-[#1c1f2b] px-3.5 py-1.5 text-xs font-semibold text-slate-200 hover:border-indigo-400/40"
                        >
                          <FileCode2 className="h-3.5 w-3.5" />
                          <span>Inspect Evidence</span>
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                          />
                        </button>
                      </div>
                      <AnimatePresence initial={false}>
                        {isOpen && (
                          <EvidenceDrawer
                            evidence={driver.evidence || []}
                            evidenceDigest={report.evidenceDigest}
                          />
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
