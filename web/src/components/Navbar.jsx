import React from 'react';
import { ShieldCheck, Sun, Moon, ArrowUpRight } from 'lucide-react';

export default function Navbar({ dark, onToggleDark, health, onFocusSearch }) {
  const modeLabel =
    health?.coingecko?.mode === 'coingecko_pro_onchain'
      ? 'CoinGecko Pro Onchain'
      : 'CoinGecko Onchain';

  return (
    <header className="sticky top-0 z-40 border-b border-black/[0.06] bg-[#f5f5f5]/85 backdrop-blur-xl dark:border-white/[0.08] dark:bg-[#0b0c10]/85">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <a href="#top" className="flex items-center gap-2.5 shrink-0">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#121316] text-white dark:bg-white dark:text-[#121316]">
            <ShieldCheck className="h-5 w-5" strokeWidth={2.2} />
          </span>
          <span className="text-lg font-extrabold tracking-tight text-[#121316] dark:text-white">
            TailGuard
          </span>
        </a>

        <nav className="hidden items-center gap-1 rounded-full border border-black/[0.06] bg-white px-2 py-1 text-sm font-medium text-[#525866] shadow-sm dark:border-white/[0.08] dark:bg-[#14161e] dark:text-slate-300 md:flex">
          <a href="#radar" className="rounded-full px-3.5 py-1.5 transition hover:bg-[#f5f5f5] hover:text-[#121316] dark:hover:bg-[#1c1f2b] dark:hover:text-white">
            Pool Radar
          </a>
          <a href="#console" className="rounded-full px-3.5 py-1.5 transition hover:bg-[#f5f5f5] hover:text-[#121316] dark:hover:bg-[#1c1f2b] dark:hover:text-white">
            Evidence Console
          </a>
          <a href="#sentinel" className="rounded-full px-3.5 py-1.5 transition hover:bg-[#f5f5f5] hover:text-[#121316] dark:hover:bg-[#1c1f2b] dark:hover:text-white">
            Sentinel
          </a>
          <a href="#mcp" className="rounded-full px-3.5 py-1.5 transition hover:bg-[#f5f5f5] hover:text-[#121316] dark:hover:bg-[#1c1f2b] dark:hover:text-white">
            MCP Server
          </a>
        </nav>

        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-1.5 rounded-full border border-black/[0.07] bg-white px-3 py-1.5 text-xs font-medium text-[#475569] dark:border-white/[0.08] dark:bg-[#14161e] dark:text-slate-300 lg:flex">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span>{modeLabel} · Solana Mainnet</span>
          </div>

          <button
            type="button"
            onClick={onToggleDark}
            aria-label="Toggle color theme"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-black/[0.08] bg-white text-[#121316] transition hover:bg-slate-100 dark:border-white/[0.1] dark:bg-[#14161e] dark:text-slate-200 dark:hover:bg-[#1c1f2b]"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onFocusSearch}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#121316] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#2a2d35] dark:bg-white dark:text-[#121316] dark:hover:bg-slate-200 sm:text-sm"
          >
            <span>Audit Mint</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
