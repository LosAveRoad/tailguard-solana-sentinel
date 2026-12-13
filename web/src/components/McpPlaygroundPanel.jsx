import React, { useState, useEffect } from 'react';
import { Terminal, Copy, Check, Play, Loader2 } from 'lucide-react';
import { callMcpTool } from '../api.js';

const STDIO_SNIPPET = `{
  "mcpServers": {
    "tailguard": {
      "command": "node",
      "args": ["/path/to/solana-tailguard/backend/src/mcp-server.mjs"],
      "env": {
        "COINGECKO_API_KEY": "optional-pro-key",
        "SOLANA_RPC_URL": "https://api.mainnet-beta.solana.com"
      }
    }
  }
}`;

const HTTP_SNIPPET = `curl -X POST https://tailguard.fableim.lol/api/mcp \\
  -H "Content-Type: application/json" \\
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "tailguard_scan_longtail_pools",
      "arguments": { "feed": "trending", "limit": 5 }
    }
  }'`;

const TOOL_PRESETS = [
  {
    name: 'tailguard_scan_longtail_pools',
    label: 'scan_pools',
    defaultArgs: () => ({ feed: 'trending', limit: 3 }),
  },
  {
    name: 'tailguard_audit_solana_token',
    label: 'audit_token',
    defaultArgs: (report) => ({
      address: report?.mint || 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      saveAudit: true,
    }),
  },
  {
    name: 'tailguard_verify_evidence_digest',
    label: 'verify_digest',
    defaultArgs: (report) => ({
      evidenceDigest: report?.evidenceDigest || '',
    }),
  },
  {
    name: 'tailguard_add_sentinel_watch',
    label: 'add_watch',
    defaultArgs: (report) => ({
      mint: report?.mint || 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      minLiquidityUsd: 15000,
      maxPriceDrop1hPct: -20,
      maxRiskScore: 65,
    }),
  },
];

export default function McpPlaygroundPanel({ activeReport, onSentinelUpdated }) {
  const [configTab, setConfigTab] = useState('stdio');
  const [copied, setCopied] = useState(false);
  const [selectedTool, setSelectedTool] = useState(TOOL_PRESETS[0].name);
  const [argsText, setArgsText] = useState(JSON.stringify(TOOL_PRESETS[0].defaultArgs(activeReport), null, 2));
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    const preset = TOOL_PRESETS.find((t) => t.name === selectedTool);
    if (preset) {
      setArgsText(JSON.stringify(preset.defaultArgs(activeReport), null, 2));
    }
  }, [selectedTool, activeReport?.mint, activeReport?.evidenceDigest]);

  const activeSnippet = configTab === 'stdio' ? STDIO_SNIPPET : HTTP_SNIPPET;

  const handleCopySnippet = () => {
    navigator.clipboard?.writeText(activeSnippet).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleRunTool = async () => {
    setError(null);
    setRunning(true);
    try {
      const parsedArgs = argsText.trim() ? JSON.parse(argsText) : {};
      const res = await callMcpTool(selectedTool, parsedArgs);
      setOutput(res);
      if (selectedTool === 'tailguard_add_sentinel_watch' && onSentinelUpdated) {
        onSentinelUpdated();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div
      id="mcp"
      className="scroll-mt-20 flex flex-col rounded-[28px] border border-black/[0.07] bg-white p-6 shadow-[0_8px_30px_rgba(12,13,17,0.04)] dark:border-white/[0.08] dark:bg-[#14161e]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Terminal className="h-5 w-5 text-violet-600 dark:text-violet-400" />
            <h2 className="text-lg font-extrabold tracking-tight text-[#121316] dark:text-white">
              MCP Server &amp; Live Tool Tester
            </h2>
          </div>
          <p className="mt-1 text-xs text-[#64748b] dark:text-slate-400">
            Standard Model Context Protocol JSON-RPC 2.0 (4 grounded Solana tools).
          </p>
        </div>

        <div className="inline-flex rounded-full bg-[#f5f5f5] p-1 dark:bg-[#0c0d11]">
          {[
            { id: 'stdio', label: 'stdio Config' },
            { id: 'http', label: 'HTTP RPC' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setConfigTab(t.id)}
              className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                configTab === t.id
                  ? 'bg-[#121316] text-white dark:bg-white dark:text-[#121316]'
                  : 'text-[#64748b] dark:text-slate-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Copyable MCP Config Snippet */}
      <div className="relative mt-4 rounded-2xl border border-[#222634] bg-[#0c0d11] p-4">
        <button
          type="button"
          onClick={handleCopySnippet}
          className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#14161e] px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-[#1c1f2b]"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
        <pre className="obsidian-scroll max-h-40 overflow-auto pr-16 font-mono text-[11px] leading-relaxed text-violet-200">
          {activeSnippet}
        </pre>
      </div>

      {/* Live MCP Tool Playground */}
      <div className="mt-5 rounded-2xl border border-black/[0.06] bg-[#f5f5f5] p-4 dark:border-white/[0.07] dark:bg-[#0c0d11]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#525866] dark:text-slate-400">
            Live JSON-RPC Playground
          </span>
          <span className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400">
            POST /api/mcp
          </span>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {TOOL_PRESETS.map((tool) => (
            <button
              key={tool.name}
              type="button"
              onClick={() => setSelectedTool(tool.name)}
              className={`rounded-full px-3 py-1 font-mono text-[11px] font-semibold transition ${
                selectedTool === tool.name
                  ? 'bg-indigo-600 text-white'
                  : 'border border-black/[0.08] bg-white text-[#121316] hover:border-indigo-400 dark:border-white/[0.1] dark:bg-[#14161e] dark:text-slate-300'
              }`}
            >
              {tool.label}
            </button>
          ))}
        </div>

        <div className="mt-3">
          <div className="mb-1 font-mono text-[10px] text-[#64748b] dark:text-slate-400">
            Tool: {selectedTool}
          </div>
          <textarea
            rows={4}
            value={argsText}
            onChange={(e) => setArgsText(e.target.value)}
            aria-label="MCP tool JSON arguments"
            className="w-full rounded-xl border border-[#272b3a] bg-[#0c0d11] p-3 font-mono text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        {error && (
          <p className="mt-2 text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p>
        )}

        <button
          type="button"
          onClick={handleRunTool}
          disabled={running}
          className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#121316] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#2a2d35] disabled:opacity-50 dark:bg-white dark:text-[#121316] dark:hover:bg-slate-200"
        >
          {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
          <span>{running ? 'Executing MCP Tool…' : `Run ${selectedTool}`}</span>
        </button>

        {output && (
          <div className="mt-3 rounded-xl border border-[#272b3a] bg-[#0c0d11] p-3">
            <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] text-slate-400">
              <span>JSON-RPC 2.0 Response</span>
              <span className={output?.result?.isError ? 'text-rose-400' : 'text-emerald-400'}>
                {output?.result?.isError ? 'isError: true' : '200 OK · isError: false'}
              </span>
            </div>
            <pre className="obsidian-scroll max-h-48 overflow-auto font-mono text-[11px] text-emerald-300">
              {JSON.stringify(output?.result?.structuredContent || output, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
