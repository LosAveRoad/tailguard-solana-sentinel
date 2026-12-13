import React from 'react';
import { motion } from 'framer-motion';
import { Search, ShieldAlert, Sparkles, Loader2 } from 'lucide-react';

const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

export default function HeroSection({
  inputRef,
  query,
  onQueryChange,
  onSubmitAudit,
  auditing,
  quickTrending,
  quickNew,
}) {
  const handleSubmit = (e) => {
    e.preventDefault();
    if (query.trim()) {
      onSubmitAudit(query.trim());
    }
  };

  return (
    <section id="top" className="mx-auto max-w-7xl px-4 pb-10 pt-12 sm:px-6 sm:pt-16 lg:px-8">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="mx-auto max-w-3xl text-center"
      >
        <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-black/[0.08] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#475569] shadow-sm dark:border-white/[0.1] dark:bg-[#14161e] dark:text-slate-300">
          <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
          <span>Solana × CoinGecko Grounded AI Agent</span>
        </div>

        <h1 className="text-4xl font-extrabold tracking-[-0.04em] text-[#121316] dark:text-white sm:text-5xl lg:text-[56px] lg:leading-[1.06]">
          Zero-hallucination rug radar
          <br className="hidden sm:inline" /> for Solana{' '}
          <span className="whitespace-nowrap">long-tail.</span>
        </h1>

        <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-[#525866] dark:text-slate-400 sm:text-lg">
          Every risk score traces to live CoinGecko Onchain metrics, Solana mainnet slots, and a verifiable SHA-256 evidence digest.
        </p>

        <form
          onSubmit={handleSubmit}
          className="mx-auto mt-7 flex max-w-2xl flex-col gap-2 rounded-[26px] border border-black/[0.08] bg-white p-2 shadow-[0_12px_36px_-12px_rgba(12,13,17,0.12)] dark:border-white/[0.1] dark:bg-[#14161e] sm:flex-row sm:items-center sm:rounded-full"
        >
          <div className="flex flex-1 items-center gap-2.5 pl-3 pr-2">
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="Paste any Solana SPL / Token-2022 mint or pool address…"
              aria-label="Solana token mint or pool address"
              className="w-full bg-transparent py-2 font-mono text-xs text-[#121316] placeholder:font-sans placeholder:text-slate-400 focus:outline-none dark:text-white sm:text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={auditing || !query.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-[#121316] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#2a2d35] disabled:opacity-50 dark:bg-white dark:text-[#121316] dark:hover:bg-slate-200"
          >
            {auditing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Auditing…</span>
              </>
            ) : (
              <>
                <ShieldAlert className="h-4 w-4" />
                <span>Run Audit</span>
              </>
            )}
          </button>
        </form>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs">
          <span className="text-[#64748b] dark:text-slate-400">Quick audit:</span>
          <button
            type="button"
            onClick={() => onSubmitAudit(USDC_MINT)}
            className="rounded-full border border-black/[0.08] bg-white px-3 py-1 font-medium text-[#121316] transition hover:border-indigo-400 hover:text-indigo-700 dark:border-white/[0.1] dark:bg-[#14161e] dark:text-slate-200 dark:hover:border-indigo-400"
          >
            USDC Benchmark
          </button>
          {quickTrending && (
            <button
              type="button"
              onClick={() => onSubmitAudit(quickTrending.baseToken.address)}
              className="rounded-full border border-black/[0.08] bg-white px-3 py-1 font-medium text-[#121316] transition hover:border-indigo-400 hover:text-indigo-700 dark:border-white/[0.1] dark:bg-[#14161e] dark:text-slate-200 dark:hover:border-indigo-400"
            >
              Trending: {quickTrending.baseToken.symbol || quickTrending.name}
            </button>
          )}
          {quickNew && (
            <button
              type="button"
              onClick={() => onSubmitAudit(quickNew.baseToken.address)}
              className="rounded-full border border-black/[0.08] bg-white px-3 py-1 font-medium text-[#121316] transition hover:border-indigo-400 hover:text-indigo-700 dark:border-white/[0.1] dark:bg-[#14161e] dark:text-slate-200 dark:hover:border-indigo-400"
            >
              New Launch: {quickNew.baseToken.symbol || quickNew.name}
            </button>
          )}
        </div>
      </motion.div>
    </section>
  );
}
