import React, { useState, useEffect } from 'react';
import {
  Bell,
  Plus,
  RefreshCw,
  Trash2,
  Check,
  FileCode2,
  ShieldAlert,
  Loader2,
} from 'lucide-react';
import { formatUsd, shortAddr, verdictStyles, formatRelativeAge } from '../format.js';

export default function SentinelWatchPanel({
  activeReport,
  watchlist,
  alerts,
  polling,
  adding,
  onAddWatch,
  onRemoveWatch,
  onPollAll,
  onAckAlert,
  onSelectMint,
}) {
  const [mint, setMint] = useState('');
  const [minLiquidityUsd, setMinLiquidityUsd] = useState(15000);
  const [maxPriceDrop1hPct, setMaxPriceDrop1hPct] = useState(-20);
  const [maxRiskScore, setMaxRiskScore] = useState(65);
  const [expandedAlertId, setExpandedAlertId] = useState(null);
  const [formError, setFormError] = useState(null);

  useEffect(() => {
    if (activeReport?.mint) {
      setMint(activeReport.mint);
      const suggested = activeReport.actionDraft?.sentinelSuggestedRules;
      if (suggested) {
        setMinLiquidityUsd(suggested.minLiquidityUsd ?? 15000);
        setMaxPriceDrop1hPct(suggested.maxPriceDrop1hPct ?? -20);
        setMaxRiskScore(suggested.maxRiskScore ?? 65);
      }
    }
  }, [activeReport?.mint]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError(null);
    if (!mint.trim()) return;
    try {
      await onAddWatch({
        mint: mint.trim(),
        minLiquidityUsd: Number(minLiquidityUsd),
        maxPriceDrop1hPct: Number(maxPriceDrop1hPct),
        maxRiskScore: Number(maxRiskScore),
        alertOnAuthorityChange: true,
      });
    } catch (err) {
      setFormError(err.message);
    }
  };

  return (
    <div
      id="sentinel"
      className="scroll-mt-20 flex flex-col rounded-[28px] border border-black/[0.07] bg-white p-6 shadow-[0_8px_30px_rgba(12,13,17,0.04)] dark:border-white/[0.08] dark:bg-[#14161e]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Bell className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-lg font-extrabold tracking-tight text-[#121316] dark:text-white">
              Autonomous Sentinel Watchlist
            </h2>
          </div>
          <p className="mt-1 text-xs text-[#64748b] dark:text-slate-400">
            SQLite-persisted continuous monitor with grounded alerts &amp; risk drafts.
          </p>
        </div>

        <button
          type="button"
          onClick={onPollAll}
          disabled={polling || watchlist.length === 0}
          className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-[#f5f5f5] px-3.5 py-1.5 text-xs font-semibold text-[#121316] transition hover:bg-slate-200 disabled:opacity-50 dark:border-white/[0.1] dark:bg-[#1c1f2b] dark:text-slate-200"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${polling ? 'animate-spin' : ''}`} />
          <span>Poll Now</span>
        </button>
      </div>

      {/* Add Watch Form */}
      <form
        onSubmit={handleSubmit}
        className="mt-5 rounded-2xl border border-black/[0.06] bg-[#f5f5f5] p-4 dark:border-white/[0.07] dark:bg-[#0c0d11]"
      >
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
          <div className="sm:col-span-12">
            <label className="text-[10px] font-semibold uppercase tracking-wider text-[#64748b] dark:text-slate-400">
              Solana Mint Address
            </label>
            <input
              type="text"
              value={mint}
              onChange={(e) => setMint(e.target.value)}
              placeholder="Paste Solana mint address…"
              className="mt-1 w-full rounded-xl border border-black/[0.08] bg-white px-3 py-2 font-mono text-xs text-[#121316] focus:border-indigo-500 focus:outline-none dark:border-white/[0.1] dark:bg-[#14161e] dark:text-white"
            />
          </div>

          <div className="sm:col-span-4">
            <label className="text-[10px] font-semibold uppercase tracking-wider text-[#64748b] dark:text-slate-400">
              Min Liq ($)
            </label>
            <input
              type="number"
              value={minLiquidityUsd}
              onChange={(e) => setMinLiquidityUsd(e.target.value)}
              className="mt-1 w-full rounded-xl border border-black/[0.08] bg-white px-3 py-2 font-mono text-xs text-[#121316] focus:border-indigo-500 focus:outline-none dark:border-white/[0.1] dark:bg-[#14161e] dark:text-white"
            />
          </div>
          <div className="sm:col-span-4">
            <label className="text-[10px] font-semibold uppercase tracking-wider text-[#64748b] dark:text-slate-400">
              1h Drop (%)
            </label>
            <input
              type="number"
              value={maxPriceDrop1hPct}
              onChange={(e) => setMaxPriceDrop1hPct(e.target.value)}
              className="mt-1 w-full rounded-xl border border-black/[0.08] bg-white px-3 py-2 font-mono text-xs text-[#121316] focus:border-indigo-500 focus:outline-none dark:border-white/[0.1] dark:bg-[#14161e] dark:text-white"
            />
          </div>
          <div className="sm:col-span-4">
            <label className="text-[10px] font-semibold uppercase tracking-wider text-[#64748b] dark:text-slate-400">
              Max Risk
            </label>
            <input
              type="number"
              min="1"
              max="100"
              value={maxRiskScore}
              onChange={(e) => setMaxRiskScore(e.target.value)}
              className="mt-1 w-full rounded-xl border border-black/[0.08] bg-white px-3 py-2 font-mono text-xs text-[#121316] focus:border-indigo-500 focus:outline-none dark:border-white/[0.1] dark:bg-[#14161e] dark:text-white"
            />
          </div>
        </div>

        {formError && (
          <p className="mt-2 text-xs font-medium text-rose-600 dark:text-rose-400">{formError}</p>
        )}

        <button
          type="submit"
          disabled={adding || !mint.trim()}
          className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#121316] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#2a2d35] disabled:opacity-50 dark:bg-white dark:text-[#121316] dark:hover:bg-slate-200"
        >
          {adding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
          <span>Add Mint &amp; Evaluate Rules</span>
        </button>
      </form>

      {/* Active Watchlist */}
      <div className="mt-5">
        <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[#64748b] dark:text-slate-400">
          <span>Monitored Mints ({watchlist.length})</span>
          <span className="font-mono text-[10px] font-normal">Auth-change guard ON</span>
        </div>

        {watchlist.length === 0 ? (
          <div className="mt-2.5 rounded-2xl border border-dashed border-black/10 p-4 text-center text-xs text-[#64748b] dark:border-white/10 dark:text-slate-400">
            No tokens watched yet. Click &ldquo;Watch in Sentinel&rdquo; above or submit a mint.
          </div>
        ) : (
          <div className="mt-2.5 space-y-2">
            {watchlist.map((item) => {
              const vStyle = verdictStyles(item.lastState?.verdict || 'CAUTION');
              return (
                <div
                  key={item.mint}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-black/[0.06] bg-[#fafafa] px-3.5 py-3 dark:border-white/[0.07] dark:bg-[#0c0d11]"
                >
                  <button
                    type="button"
                    onClick={() => onSelectMint(item.mint)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-[#121316] dark:text-white">
                        {item.symbol || shortAddr(item.mint, 5, 4)}
                      </span>
                      {item.lastState?.verdict && (
                        <span className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold ${vStyle.lightBadge}`}>
                          {item.lastState.verdict} · {item.lastState.riskScore}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-2 font-mono text-[11px] text-[#64748b] dark:text-slate-400">
                      <span>Liq {formatUsd(item.lastState?.liquidityUsd)}</span>
                      <span>·</span>
                      <span>Floor {formatUsd(item.rules?.minLiquidityUsd)}</span>
                      {item.lastState?.checkedAtUtc && (
                        <>
                          <span>·</span>
                          <span>{formatRelativeAge(item.lastState.checkedAtUtc)}</span>
                        </>
                      )}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onRemoveWatch(item.mint)}
                    aria-label={`Remove ${item.symbol || item.mint} from watchlist`}
                    className="rounded-full p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Grounded Alerts Feed */}
      <div className="mt-5">
        <div className="text-xs font-bold uppercase tracking-wider text-[#64748b] dark:text-slate-400">
          Grounded Alert Feed ({alerts.length})
        </div>

        {alerts.length === 0 ? (
          <p className="mt-2 text-xs text-[#64748b] dark:text-slate-400">
            No breached thresholds yet. Alerts carry full JSONPath evidence &amp; SHA-256 digests.
          </p>
        ) : (
          <div className="mt-2.5 max-h-64 space-y-2 overflow-y-auto pr-1">
            {alerts.slice(0, 8).map((alert) => {
              const open = expandedAlertId === alert.id;
              return (
                <div
                  key={alert.id}
                  className={`rounded-2xl border p-3 text-xs ${
                    alert.acknowledged
                      ? 'border-black/[0.06] bg-[#fafafa] opacity-70 dark:border-white/[0.06] dark:bg-[#0c0d11]'
                      : 'border-rose-200 bg-rose-50/70 dark:border-rose-500/30 dark:bg-rose-500/10'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <ShieldAlert className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                        <span className="font-mono text-[10px] font-bold text-rose-700 dark:text-rose-300">
                          {alert.ruleType}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          {formatRelativeAge(alert.createdAtUtc)}
                        </span>
                      </div>
                      <p className="mt-1 font-medium text-[#121316] dark:text-slate-100">
                        {alert.summary}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setExpandedAlertId(open ? null : alert.id)}
                        className="rounded-full border border-black/10 bg-white px-2 py-1 text-[10px] font-semibold text-[#121316] dark:border-white/10 dark:bg-[#14161e] dark:text-slate-200"
                      >
                        <FileCode2 className="h-3 w-3" />
                      </button>
                      {!alert.acknowledged && (
                        <button
                          type="button"
                          onClick={() => onAckAlert(alert.id)}
                          aria-label="Acknowledge alert"
                          className="rounded-full bg-[#121316] px-2 py-1 text-[10px] font-semibold text-white dark:bg-white dark:text-[#121316]"
                        >
                          <Check className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {open && (
                    <pre className="obsidian-scroll mt-2 max-h-36 overflow-auto rounded-xl bg-[#0c0d11] p-2.5 font-mono text-[10px] text-emerald-300">
                      {JSON.stringify(
                        {
                          evidenceDigest: alert.evidenceDigest,
                          actionDraft: alert.actionDraft,
                          evidence: alert.evidence,
                        },
                        null,
                        2
                      )}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
