# TailGuard — 3-Minute Live Demo & Recording Script

> **Target Runtime**: `2:45 – 3:00`  
> **Live URL**: `https://tailguard.fableim.lol`  
> **Resolution**: `1440×900` (Light Mode default, brief Dark Mode toggle optional)  
> **Preparation**: Open `https://tailguard.fableim.lol` in Chrome with a clean window. Keep a terminal tab ready if you want to show `npm run test:integration` or `curl /api/mcp`.

---

## Beat 1 · The Problem & Live Long-Tail Radar (`0:00 – 0:40`)

**On Screen**: Land on `https://tailguard.fableim.lol` showing the Hero and **Live Solana Long-Tail Radar**.

**Narration**:
> "Every day, thousands of long-tail tokens launch on Solana across Pump.fun, PumpSwap, Raydium, and Meteora. Traders and AI agents constantly get burned by active mint/freeze authorities, Token-2022 permanent delegates, and micro-trade volume bots — while generic LLM bots hallucinate numbers.
>
> This is **TailGuard**: a zero-hallucination Solana long-tail due-diligence and rug-pull sentinel powered by real-time **CoinGecko Onchain API** and **Solana Mainnet RPC**.
>
> Right at the top, our Live Radar streams real Solana trending pools directly from CoinGecko Onchain — complete with exact endpoint provenance, live UTC timestamp, 5m/1h/24h moves, liquidity reserves, and 1-hour buy/sell order flow."

**Actions**:
1. Point out the live `Source:` URL and UTC timestamp bar in the Radar card.
2. Click the **`New Pools`** toggle to show freshly launched Solana pools streaming live, then click **`Audit`** on a newly launched long-tail pool!

---

## Beat 2 · Obsidian Zero-Hallucination Evidence Console (`0:40 – 1:40`)

**On Screen**: Smooth-scroll into the **Obsidian Evidence Console** showing the newly audited long-tail token's real Risk Score (`HIGH_RISK` / `CRITICAL_RUG` or `SAFE`), live `Solana Slot #...`, and `Token-2022` / `SPL Token` badge.

**Narration**:
> "Clicking any pool — or pasting any Solana mint or pool address — triggers a live dual-source audit.
>
> TailGuard inspects raw Solana Mainnet `getAccountInfo(jsonParsed)` at the exact current slot to check `mintAuthority`, `freezeAuthority`, and **Token-2022 extensions** like `permanentDelegate`, `transferHook`, or hidden transfer fees, and combines that with CoinGecko Onchain liquidity, holder distribution, developer share, and swap microstructure.
>
> Crucially, **TailGuard cannot hallucinate**. Every single claim in this verdict carries an **`Inspect Evidence`** button."

**Actions**:
1. Click **`Inspect Evidence`** on the top claim (e.g., `Mint Authority Renounced` or `Thin Long-Tail Liquidity`).
   - Highlight the raw `source` (`solana_rpc` or `coingecko_onchain`), exact `endpoint`, exact `jsonPath`, raw `observedValue`, rule `threshold`, and Solana `slot`.
2. Click **`Verify Digest`** in the top-right **SHA-256 Evidence Digest** card.
   - Wait ~200ms as **`Verified · N/N grounded`** turns green.
   - Explain: *"TailGuard hashes the canonical JSON of every claim, driver, and anchor into a SHA-256 digest. If a single field is modified, cryptographic verification fails."*
3. Click the **`Why Did It Move`** tab inside the Obsidian Console.
   - Show the market regime badge, 1h Buy Share, 24h Liquidity Turnover, and Avg Trade Size (highlighting how TailGuard flags micro-trade wash-bot churn) — expand **`Inspect Evidence`** on one movement driver.

---

## Beat 3 · Benchmark Contrast (`USDC`) & Autonomous Sentinel Watchlist (`1:40 – 2:15`)

**On Screen**: Click the **`USDC Benchmark`** quick chip (or **`Watch in Sentinel`** on the audited long-tail pool), then scroll to **Autonomous Sentinel Watchlist**.

**Narration**:
> "Let's also check how TailGuard handles an institutional asset like USDC: it truthfully surfaces Circle's real active on-chain `mintAuthority` and `freezeAuthority` from Solana RPC, while contextualizing it via CoinGecko's main directory rank and multi-million-dollar reserves so it doesn't falsely scream rug-pull.
>
> Once you find a long-tail pool you care about, click **Watch in Sentinel**. TailGuard persists the mint in SQLite with configurable liquidity floor, 1-hour drawdown, risk ceiling, and on-chain authority-mutation guards. Its background poller continuously re-audits and emits grounded alerts complete with evidence JSON and a pre-trade policy draft."

**Actions**:
1. Click **`Watch in Sentinel`** (or click **`Poll Now`** inside the Sentinel card) to show live SQLite watchlist updates.

---

## Beat 4 · Native MCP Server & Live JSON-RPC Playground (`2:15 – 2:55`)

**On Screen**: Focus on the **MCP Server & Live Tool Tester** card right beside Sentinel.

**Narration**:
> "Finally, TailGuard isn't just a dashboard — it's an **agent-native MCP Server** ready for Claude Desktop, Cursor, or Antigravity via stdio or HTTP JSON-RPC 2.0.
>
> We expose 4 grounded tools: `tailguard_scan_longtail_pools`, `tailguard_audit_solana_token`, `tailguard_verify_evidence_digest`, and `tailguard_add_sentinel_watch`."

**Actions**:
1. Show the one-click copyable `stdio Config` and `HTTP RPC` tabs.
2. Select **`verify_digest`** (prefilled with the live SHA-256 `evidenceDigest` from the audit above!) and click **`Run tailguard_verify_evidence_digest`**.
3. Highlight `200 OK · isError: false` with `"valid": true, "digestMatches": true, "groundingComplete": true` in the live JSON-RPC response box!

**Closing Line (`2:55 – 3:00`)**:
> "Real CoinGecko Onchain feeds, real Solana Mainnet slots, verifiable SHA-256 evidence chains, and plug-and-play MCP tooling — try **TailGuard** live at `tailguard.fableim.lol`. Thank you!"
