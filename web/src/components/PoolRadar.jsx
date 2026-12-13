import React from 'react';
import { motion } from 'framer-motion';
import { Flame, Sparkles, RefreshCw, ShieldCheck, ArrowRight, Clock } from 'lucide-react';
import { formatPrice, formatUsd, formatPct, formatRelativeAge, shortAddr } from '../format.js';

function ChangePill({ value }) {
  if (value === null || value === undefined) {
    return <span className="font-mono text-xs text-slate-400">—</span>;
  }
  const positive = value >= 0;
  return (
    <span
      className={`inline-flex items-center rounded-md px-1.5 py-0.5 font-mono text-xs font-semibold ${
        positive
          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
          : 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
      }`}
    >
      {formatPct(value)}
    </span>
  );
}

function BuySellBar({ tx }) {
  const buys = tx?.buys ?? 0;
  const sells = tx?.sells ?? 0;
  const total = buys + sells;
  if (total === 0) return <span className="font-mono text-xs text-slate-400">—</span>;
  const buyPct = Math.round((buys / total) * 100);
  return (
    <div className="w-24">
      <div className="mb-1 flex justify-between font-mono text-[10px] font-medium">
        <span className="text-emerald-600 dark:text-emerald-400">{buys}B</span>
        <span className="text-rose-600 dark:text-rose-400">{sells}S</span>
      </div>
      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-rose-200 dark:bg-rose-950/70">
        <div
          className="h-full bg-emerald-500 transition-all"
          style={{ width: `${buyPct}%` }}
        />
      </div>
    </div>
  );
}

export default function PoolRadar({
  feed,
  duration,
  poolsData,
  loading,
  error,
  activeMint,
  onFeedChange,
  onDurationChange,
  onRefresh,
  onSelectPool,
}) {
  const pools = poolsData?.pools || [];

  return (
    <section id="radar" className="scroll-mt-20 mx-auto max-w-7xl px-4 pb-10 sm:px-6 lg:px-8">
      <div className="rounded-[28px] border border-black/[0.07] bg-white p-5 shadow-[0_8px_30px_rgba(12,13,17,0.04)] dark:border-white/[0.08] dark:bg-[#14161e] sm:p-7">
        {/* Header Row */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-extrabold tracking-tight text-[#121316] dark:text-white sm:text-2xl">
                Live Solana Long-Tail Radar
              </h2>
              <span className="shrink-0 whitespace-nowrap rounded-full bg-[#f5f5f5] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#525866] dark:bg-[#1c1f2b] dark:text-slate-300">
                {pools.length} pools
              </span>
            </div>
            <p className="mt-1 text-xs text-[#64748b] dark:text-slate-400">
              Real-time CoinGecko Onchain stream · Click any pool to inspect on-chain permissions & evidence chain.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Segmented Pill Toggle */}
            <div className="inline-flex rounded-full bg-[#f5f5f5] p-1 dark:bg-[#0c0d11]">
              {[
                { id: 'trending', label: 'Trending', icon: Flame },
                { id: 'new', label: 'New Pools', icon: Sparkles },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = feed === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onFeedChange(tab.id)}
                    className={`relative inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'text-white dark:text-[#121316]'
                        : 'text-[#525866] hover:text-[#121316] dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="radar-feed-pill"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-full bg-[#121316] dark:bg-white"
                      />
                    )}
                    <Icon className="relative z-10 h-3.5 w-3.5" />
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {feed === 'trending' && (
              <div className="inline-flex rounded-full border border-black/[0.07] bg-white p-0.5 dark:border-white/[0.08] dark:bg-[#0c0d11]">
                {['5m', '1h', '24h'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => onDurationChange(d)}
                    className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold transition ${
                      duration === d
                        ? 'bg-indigo-600 text-white'
                        : 'text-[#64748b] hover:text-[#121316] dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3 py-1.5 text-xs font-semibold text-[#121316] transition hover:bg-[#f5f5f5] disabled:opacity-50 dark:border-white/[0.1] dark:bg-[#1c1f2b] dark:text-slate-200"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Sync</span>
            </button>
          </div>
        </div>

        {/* Source Provenance Bar */}
        {poolsData?.fetchedAtUtc && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#f5f5f5] px-3.5 py-2 text-[11px] text-[#525866] dark:bg-[#0c0d11] dark:text-slate-400">
            <span className="truncate font-mono">
              Source: {poolsData.endpoint}
            </span>
            <span className="inline-flex items-center gap-1 shrink-0 font-mono">
              <Clock className="h-3 w-3" />
              {new Date(poolsData.fetchedAtUtc).toISOString().replace('T', ' ').slice(0, 19)} UTC
            </span>
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
            {error}
          </div>
        )}

        {/* Desktop Table View */}
        <div className="mt-5 hidden overflow-x-auto lg:block">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-black/[0.06] text-[11px] font-semibold uppercase tracking-wider text-[#64748b] dark:border-white/[0.07] dark:text-slate-400">
                <th className="pb-3 pr-3">Pool / Token</th>
                <th className="pb-3 px-3">Price</th>
                <th className="pb-3 px-3">5m / 1h / 24h</th>
                <th className="pb-3 px-3">Liquidity</th>
                <th className="pb-3 px-3">24h Vol</th>
                <th className="pb-3 px-3">1h Flow</th>
                <th className="pb-3 px-3">Age</th>
                <th className="pb-3 pl-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
              {loading && pools.length === 0
                ? Array.from({ length: 6 }).map((_, i) => (
                    <tr key={i} className="animate-pulse">
                      <td colSpan={8} className="py-4">
                        <div className="h-8 rounded-xl bg-slate-100 dark:bg-[#1c1f2b]" />
                      </td>
                    </tr>
                  ))
                : pools.slice(0, 10).map((pool) => {
                    const isSelected = activeMint && activeMint === pool.baseToken.address;
                    return (
                      <tr
                        key={pool.poolAddress}
                        onClick={() => onSelectPool(pool.baseToken.address)}
                        className={`group cursor-pointer transition ${
                          isSelected
                            ? 'bg-indigo-50/70 dark:bg-indigo-500/10'
                            : 'hover:bg-[#f5f5f5]/80 dark:hover:bg-[#1c1f2b]/60'
                        }`}
                      >
                        <td className="py-3.5 pr-3">
                          <div className="flex items-center gap-3">
                            {pool.baseToken.imageUrl ? (
                              <img
                                src={pool.baseToken.imageUrl}
                                alt={pool.baseToken.symbol || 'token'}
                                className="h-9 w-9 rounded-full border border-black/[0.06] object-cover dark:border-white/10"
                                loading="lazy"
                              />
                            ) : (
                              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#efe6ff] text-xs font-bold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                                {(pool.baseToken.symbol || '?').slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate font-bold text-sm text-[#121316] dark:text-white">
                                  {pool.baseToken.symbol || pool.name}
                                </span>
                                <span className="rounded-md bg-[#f5f5f5] px-1.5 py-0.5 text-[10px] font-semibold text-[#525866] dark:bg-[#1c1f2b] dark:text-slate-300">
                                  {pool.dexName}
                                </span>
                              </div>
                              <div className="font-mono text-[11px] text-[#64748b] dark:text-slate-400">
                                {shortAddr(pool.baseToken.address, 5, 4)}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3.5 font-mono text-xs font-semibold text-[#121316] dark:text-slate-100">
                          {formatPrice(pool.baseTokenPriceUsd)}
                        </td>
                        <td className="px-3 py-3.5">
                          <div className="flex items-center gap-1">
                            <ChangePill value={pool.priceChangePct?.m5} />
                            <ChangePill value={pool.priceChangePct?.h1} />
                            <ChangePill value={pool.priceChangePct?.h24} />
                          </div>
                        </td>
                        <td className="px-3 py-3.5 font-mono text-xs font-semibold text-[#121316] dark:text-slate-200">
                          {formatUsd(pool.reserveInUsd)}
                        </td>
                        <td className="px-3 py-3.5 font-mono text-xs text-[#525866] dark:text-slate-300">
                          {formatUsd(pool.volumeUsd?.h24)}
                        </td>
                        <td className="px-3 py-3.5">
                          <BuySellBar tx={pool.transactions?.h1 || pool.transactions?.m5} />
                        </td>
                        <td className="px-3 py-3.5 font-mono text-xs text-[#64748b] dark:text-slate-400">
                          {formatRelativeAge(pool.poolCreatedAt)}
                        </td>
                        <td className="py-3.5 pl-3 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectPool(pool.baseToken.address);
                            }}
                            className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                              isSelected
                                ? 'bg-indigo-600 text-white'
                                : 'bg-[#121316] text-white group-hover:bg-indigo-600 dark:bg-white dark:text-[#121316] dark:group-hover:bg-indigo-400 dark:group-hover:text-white'
                            }`}
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            <span>{isSelected ? 'Audited' : 'Audit'}</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
            </tbody>
          </table>
        </div>

        {/* Mobile / Tablet Card Grid (Zero Horizontal Overflow) */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:hidden">
          {pools.slice(0, 8).map((pool) => {
            const isSelected = activeMint && activeMint === pool.baseToken.address;
            return (
              <div
                key={pool.poolAddress}
                onClick={() => onSelectPool(pool.baseToken.address)}
                className={`cursor-pointer rounded-2xl border p-4 transition ${
                  isSelected
                    ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-500/10'
                    : 'border-black/[0.07] bg-[#fafafa] hover:border-black/20 dark:border-white/[0.08] dark:bg-[#0c0d11]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {pool.baseToken.imageUrl ? (
                      <img
                        src={pool.baseToken.imageUrl}
                        alt={pool.baseToken.symbol || 'token'}
                        className="h-8 w-8 rounded-full object-cover shrink-0"
                        loading="lazy"
                      />
                    ) : (
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#efe6ff] text-xs font-bold text-indigo-700">
                        {(pool.baseToken.symbol || '?').slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-[#121316] dark:text-white">
                        {pool.baseToken.symbol || pool.name}
                      </div>
                      <div className="text-[11px] text-[#64748b] dark:text-slate-400">
                        {pool.dexName} · {formatRelativeAge(pool.poolCreatedAt)}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-xs font-bold text-[#121316] dark:text-white">
                      {formatPrice(pool.baseTokenPriceUsd)}
                    </div>
                    <ChangePill value={pool.priceChangePct?.h1} />
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-black/[0.06] pt-2.5 text-xs dark:border-white/[0.07]">
                  <div className="flex gap-3 font-mono">
                    <span className="text-[#525866] dark:text-slate-400">
                      Liq <strong className="text-[#121316] dark:text-white">{formatUsd(pool.reserveInUsd)}</strong>
                    </span>
                    <span className="text-[#525866] dark:text-slate-400">
                      24h <strong className="text-[#121316] dark:text-white">{formatUsd(pool.volumeUsd?.h24)}</strong>
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400">
                    Audit <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
