import React, { useState, useEffect, useRef, useCallback } from 'react';
import Navbar from './components/Navbar.jsx';
import HeroSection from './components/HeroSection.jsx';
import PoolRadar from './components/PoolRadar.jsx';
import ObsidianAuditConsole from './components/ObsidianAuditConsole.jsx';
import PastelBentoStrip from './components/PastelBentoStrip.jsx';
import SentinelWatchPanel from './components/SentinelWatchPanel.jsx';
import McpPlaygroundPanel from './components/McpPlaygroundPanel.jsx';
import {
  fetchHealth,
  fetchPools,
  auditToken,
  verifyDigest,
  fetchWatchlist,
  addWatch,
  removeWatch,
  pollSentinel,
  fetchAlerts,
  ackAlert,
} from './api.js';

export default function App() {
  const [dark, setDark] = useState(false);
  const [health, setHealth] = useState(null);

  // Pool Radar state
  const [feed, setFeed] = useState('trending');
  const [duration, setDuration] = useState('24h');
  const [poolsData, setPoolsData] = useState(null);
  const [poolsLoading, setPoolsLoading] = useState(true);
  const [poolsError, setPoolsError] = useState(null);
  const [quickNewPool, setQuickNewPool] = useState(null);

  // Audit Console state
  const [query, setQuery] = useState('');
  const [report, setReport] = useState(null);
  const [auditing, setAuditing] = useState(false);
  const [auditError, setAuditError] = useState(null);
  const [verification, setVerification] = useState(null);
  const [verifying, setVerifying] = useState(false);

  // Sentinel state
  const [watchlist, setWatchlist] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [addingWatch, setAddingWatch] = useState(false);
  const [pollingSentinel, setPollingSentinel] = useState(false);

  const searchInputRef = useRef(null);
  const initialAuditDone = useRef(false);

  useEffect(() => {
    const root = document.documentElement;
    if (dark) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [dark]);

  const loadSentinel = useCallback(async () => {
    try {
      const [wl, al] = await Promise.all([fetchWatchlist(), fetchAlerts(20)]);
      setWatchlist(wl.watchlist || []);
      setAlerts(al.alerts || []);
    } catch {
      // Keep UI responsive
    }
  }, []);

  const runAudit = useCallback(async (address, { forceRefresh = false, scrollToConsole = false } = {}) => {
    const cleaned = String(address || '').trim();
    if (!cleaned) return;
    setQuery(cleaned);
    setAuditing(true);
    setAuditError(null);
    setVerification(null);

    if (scrollToConsole) {
      document.getElementById('console')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    try {
      const data = await auditToken(cleaned, { forceRefresh });
      setReport(data);
    } catch (err) {
      setAuditError(err.message);
    } finally {
      setAuditing(false);
    }
  }, []);

  const loadPools = useCallback(
    async (targetFeed = feed, targetDuration = duration, refresh = false) => {
      setPoolsLoading(true);
      setPoolsError(null);
      try {
        const data = await fetchPools({ feed: targetFeed, duration: targetDuration, limit: 12, refresh });
        setPoolsData(data);
        if (targetFeed === 'new' && data.pools?.[0]) {
          setQuickNewPool(data.pools[0]);
        }
        // On first page load, automatically audit the #1 live trending pool so the Obsidian Console is immediately alive with real data
        if (!initialAuditDone.current && data.pools?.[0]?.baseToken?.address) {
          initialAuditDone.current = true;
          runAudit(data.pools[0].baseToken.address);
        }
      } catch (err) {
        setPoolsError(err.message);
      } finally {
        setPoolsLoading(false);
      }
    },
    [feed, duration, runAudit]
  );

  useEffect(() => {
    fetchHealth().then(setHealth).catch(() => {});
    loadSentinel();
    loadPools('trending', '24h', false);
    // Gentle secondary fetch for quick New Pool chip
    const timer = setTimeout(() => {
      fetchPools({ feed: 'new', limit: 3 })
        .then((d) => {
          if (d.pools?.[0]) setQuickNewPool(d.pools[0]);
        })
        .catch(() => {});
    }, 1800);
    return () => clearTimeout(timer);
  }, []);

  const handleFeedChange = (nextFeed) => {
    setFeed(nextFeed);
    loadPools(nextFeed, duration, false);
  };

  const handleDurationChange = (nextDuration) => {
    setDuration(nextDuration);
    loadPools(feed, nextDuration, false);
  };

  const handleVerify = async (targetReport) => {
    if (!targetReport) return;
    setVerifying(true);
    try {
      const res = await verifyDigest({ report: targetReport });
      setVerification(res);
    } catch {
      setVerification({ valid: false });
    } finally {
      setVerifying(false);
    }
  };

  const handleAddWatch = async (payload) => {
    setAddingWatch(true);
    try {
      await addWatch(payload);
      await loadSentinel();
    } finally {
      setAddingWatch(false);
    }
  };

  const handleQuickWatch = async (targetReport) => {
    if (!targetReport?.mint) return;
    const suggested = targetReport.actionDraft?.sentinelSuggestedRules || {};
    await handleAddWatch({
      mint: targetReport.mint,
      minLiquidityUsd: suggested.minLiquidityUsd ?? 15000,
      maxPriceDrop1hPct: suggested.maxPriceDrop1hPct ?? -20,
      maxRiskScore: suggested.maxRiskScore ?? 65,
      alertOnAuthorityChange: true,
    });
    document.getElementById('sentinel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleRemoveWatch = async (mint) => {
    await removeWatch(mint);
    await loadSentinel();
  };

  const handlePollAll = async () => {
    setPollingSentinel(true);
    try {
      await pollSentinel();
      await loadSentinel();
    } finally {
      setPollingSentinel(false);
    }
  };

  const handleAckAlert = async (id) => {
    await ackAlert(id);
    await loadSentinel();
  };

  const handleFocusSearch = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => searchInputRef.current?.focus(), 250);
  };

  return (
    <div className="min-h-screen bg-[#f5f5f5] text-[#121316] transition-colors dark:bg-[#0b0c10] dark:text-[#f4f5f7]">
      <Navbar
        dark={dark}
        onToggleDark={() => setDark((d) => !d)}
        health={health}
        onFocusSearch={handleFocusSearch}
      />

      <main>
        <HeroSection
          inputRef={searchInputRef}
          query={query}
          onQueryChange={setQuery}
          onSubmitAudit={(addr) => runAudit(addr, { scrollToConsole: true })}
          auditing={auditing}
          quickTrending={feed === 'trending' ? poolsData?.pools?.[0] : null}
          quickNew={quickNewPool}
        />

        <PoolRadar
          feed={feed}
          duration={duration}
          poolsData={poolsData}
          loading={poolsLoading}
          error={poolsError}
          activeMint={report?.mint || null}
          onFeedChange={handleFeedChange}
          onDurationChange={handleDurationChange}
          onRefresh={() => loadPools(feed, duration, true)}
          onSelectPool={(mint) => runAudit(mint, { scrollToConsole: true })}
        />

        <ObsidianAuditConsole
          report={report}
          loading={auditing}
          error={auditError}
          onReAudit={(mint) => runAudit(mint, { forceRefresh: true })}
          onVerifyDigest={handleVerify}
          verification={verification}
          verifying={verifying}
          onQuickWatch={handleQuickWatch}
          watchingBusy={addingWatch}
        />

        <PastelBentoStrip />

        <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <SentinelWatchPanel
              activeReport={report}
              watchlist={watchlist}
              alerts={alerts}
              polling={pollingSentinel}
              adding={addingWatch}
              onAddWatch={handleAddWatch}
              onRemoveWatch={handleRemoveWatch}
              onPollAll={handlePollAll}
              onAckAlert={handleAckAlert}
              onSelectMint={(mint) => runAudit(mint, { scrollToConsole: true })}
            />
            <McpPlaygroundPanel
              activeReport={report}
              onSentinelUpdated={loadSentinel}
            />
          </div>
        </section>
      </main>

      <footer className="border-t border-black/[0.06] bg-white py-8 dark:border-white/[0.08] dark:bg-[#14161e]">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 text-xs text-[#64748b] dark:text-slate-400 sm:flex-row sm:px-6 lg:px-8">
          <div className="font-semibold text-[#121316] dark:text-white">
            TailGuard · Solana × CoinGecko Long-Tail Hackathon
          </div>
          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
            <span>Data: CoinGecko Onchain &amp; Solana Mainnet RPC</span>
            <span>·</span>
            <span>Zero-Hallucination SHA-256 Evidence Chain</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
