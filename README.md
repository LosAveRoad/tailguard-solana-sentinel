# TailGuard — Zero-Hallucination Solana Long-Tail Rug-Pull Sentinel & MCP Agent

> **Long Tail: A CoinGecko API Hackathon on Solana** · Target Track: **AI Agents**

- **Live App**: https://tailguard.fableim.lol
- **Live MCP HTTP Endpoint (`POST`)**: https://tailguard.fableim.lol/api/mcp
- **Live Health Check**: https://tailguard.fableim.lol/api/health
- **Narrated 1080p Demo Video (`2:01`)**: https://tailguard.fableim.lol/demo.mp4
- **3-Minute Demo Script**: [`DEMO_SCRIPT_3MIN.md`](DEMO_SCRIPT_3MIN.md)

Every day, thousands of SPL and Token-2022 tokens launch across PumpSwap, Pump.fun, Raydium, Orca, and Meteora. Traders and autonomous AI agents get burned by active mint/freeze authorities, Token-2022 `permanentDelegate` or `transferHook` backdoors, whale concentration, and micro-trade volume-bot churn — while generic LLM security bots routinely hallucinate metrics.

**TailGuard** eliminates fabricated scores with a **100% grounded due-diligence engine, autonomous SQLite Sentinel watchlist, and native Model Context Protocol (MCP) server**: every claim and price-movement attribution is programmatically forced to cite raw **CoinGecko Onchain API** + **Solana Mainnet RPC** endpoints, exact JSONPaths, live Solana slots, and a tamper-evident **SHA-256 `evidenceDigest`**.

---

## Screenshots

| Hero & Live Solana Long-Tail Radar | Obsidian Evidence Console & SHA-256 Digest |
| :---: | :---: |
| ![Hero & Pool Radar](docs/screenshots/01-hero-pool-radar.png) | ![Obsidian Evidence Console](docs/screenshots/02-evidence-console.png) |

| Dark Mode Radar | Autonomous Sentinel & Live MCP Playground |
| :---: | :---: |
| ![Dark Mode](docs/screenshots/03-dark-mode-radar.png) | ![Sentinel & MCP](docs/screenshots/04-sentinel-mcp.png) |

---

## Build Timeline (Dec 1 – Dec 15, 2026)

100% of TailGuard (`backend/` Node 22 engine + SQLite Sentinel + MCP stdio/HTTP server, `web/` React 18 + Tailwind console, deterministic unit tests, live integration tests, and CDP verification) was designed and built from scratch between **Dec 10, 2026 and Dec 13, 2026** specifically for **Long Tail: A CoinGecko API Hackathon on Solana**.

---

## How Coingecko API is used

TailGuard uses **CoinGecko Onchain Solana API** (`backend/src/coingecko.mjs`) and **CoinGecko Coin Directory API** as its real-time market, pool, and microstructure backbone, with attribution displayed across the UI footer and radar source bars per the [CoinGecko Attribution Guide](https://brand.coingecko.com/resources/attribution-guide):

- **Environment-Driven Pro / Public Routing (`backend/src/config.mjs`)**:
  - When `COINGECKO_API_KEY` is configured (`COINGECKO_API_TIER=pro`), TailGuard routes calls to `https://pro-api.coingecko.com/api/v3/onchain/...` (`x-cg-pro-api-key`) and `https://pro-api.coingecko.com/api/v3/coins/...`.
  - Without a Pro key (`COINGECKO_API_TIER=public`), it seamlessly falls back to CoinGecko’s public on-chain GeckoTerminal endpoint (`https://api.geckoterminal.com/api/v2/networks/solana/...`) + `https://api.coingecko.com/api/v3/coins/{id}`, guarded by serialized request pacing, TTL caching, in-flight deduplication, stale-on-429 fallback, and exponential `Retry-After` backoff.
- **Live Endpoints Consumed**:
  - `GET /networks/solana/trending_pools?include=base_token,quote_token,dex&duration={5m|1h|6h|24h}` — powers the Live Solana Long-Tail Radar and `tailguard_scan_longtail_pools`.
  - `GET /networks/solana/new_pools?include=base_token,quote_token,dex` — surfaces newly launched Solana long-tail pools in real time.
  - `GET /networks/solana/tokens/{mint}?include=top_pools` — pulls USD price, `reserve_in_usd`, `fdv_usd`, `price_change_percentage` (`m5`, `h1`, `h6`, `h24`), `volume_usd`, and 1h `transactions` (`buys`, `sells`, `buyers`, `sellers`) for *Why Did It Move* attribution and wash-bot detection.
  - `GET /networks/solana/tokens/{mint}/info` — inspects `holders.distribution_percentage.top_10`, `developer_address`, `developer_holding_percentage`, `gt_score`, `is_honeypot`, and launchpad metadata.
  - `GET /networks/solana/pools/{pool_address}?include=base_token,quote_token,dex` — resolves pasted DEX pool addresses straight to their underlying base token mint.
  - `GET /coins/{coingecko_coin_id}` — enriches established directory assets (e.g., `USDC`) to contextualize institutional mints cleanly without false rug alerts.

Every CoinGecko metric referenced in any claim or movement driver keeps its exact HTTP endpoint, JSONPath, observed raw value, and UTC fetch timestamp inside `evidence[]` and is hashed into `evidenceDigest`.

*Market & DEX pool data powered by [CoinGecko](https://www.coingecko.com/).*

---

## How Solana is used

TailGuard queries **Solana Mainnet RPC** directly (`backend/src/solana-rpc.mjs`, configurable via `SOLANA_RPC_URL` + `SOLANA_RPC_FALLBACK_URLS`):

- **`getAccountInfo(mint, { encoding: "jsonParsed", commitment: "confirmed" })`**:
  - Extracts real on-chain `mintAuthority`, `freezeAuthority`, `supply`, `decimals`, and owning program (`TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA` SPL Token vs `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb` **Token-2022**).
  - Parses **Token-2022 mint extensions** (`permanentDelegate`, `transferHook`, `transferFeeConfig` basis points, `defaultAccountState === "frozen"`, `tokenMetadata`) directly from chain state.
  - Captures exact `context.slot` alongside `fetchedAtUtc` on every citation so auditors can verify historical state directly against Solana.
- **`getTokenLargestAccounts(mint)` + Batched `getMultipleAccounts`**:
  - Resolves largest token account owners against known Raydium, PumpSwap, Orca, and Meteora pool accounts to compute **LP-excluded whale concentration**. When public RPC returns HTTP `429`, TailGuard never fabricates numbers — it records the RPC status and cross-references CoinGecko Onchain top-10 distribution transparently.
- **Zero-Hallucination Grounding & Cryptographic SHA-256 Digest (`backend/src/evidence-agent.mjs`)**:
  - An internal grounding guard rejects any verdict claim or movement driver with empty `evidence[]`. Canonical key-sorted JSON serialization produces an independently verifiable `evidenceDigest` (`POST /api/verify` or MCP tool `tailguard_verify_evidence_digest`).
- **Autonomous SQLite Sentinel (`backend/src/sentinel-db.mjs`)**:
  - Persists monitored Solana mints in native Node 22 `node:sqlite`, periodically re-auditing liquidity floors, 1h drawdowns, risk ceilings, and on-chain `mintAuthority` / `freezeAuthority` mutations to emit grounded alerts + pre-trade guardrail policies (`BLOCK_SWAP`, `RESTRICT_MICRO_SIZE`, `ALLOW_WITH_GUARDRAILS`, `ALLOW_STANDARD`).

---

## Setup & Running Locally

### Prerequisites
- **Node.js `>= 22.0.0`** (uses built-in `node:sqlite` and `node:test`, zero external backend npm dependencies!)

### 1. Configure Environment
```bash
cp .env.example .env
# Optional: set COINGECKO_API_KEY and COINGECKO_API_TIER=pro in .env
```

### 2. Build Frontend & Start Backend
```bash
cd web && npm install && npm run build
cd ../backend && npm start
# Serves UI + API + MCP HTTP at http://127.0.0.1:8105
```

### 3. Run Deterministic Unit & Live Integration Tests
```bash
cd backend
npm run test:unit         # Risk engine, Token-2022 backdoors, SHA-256 tamper check, Sentinel rules
npm run test:integration  # Live CoinGecko + Solana Mainnet RPC (>=3 tokens) + stdio MCP + HTTP API
```

---

## MCP Server Integration (`stdio` & HTTP JSON-RPC 2.0)

TailGuard exposes 4 grounded MCP tools (`tailguard_scan_longtail_pools`, `tailguard_audit_solana_token`, `tailguard_verify_evidence_digest`, `tailguard_add_sentinel_watch`):

```json
{
  "mcpServers": {
    "tailguard": {
      "command": "node",
      "args": ["/abs/path/to/tailguard-solana-sentinel/backend/src/mcp-server.mjs"],
      "env": {
        "COINGECKO_API_KEY": "",
        "SOLANA_RPC_URL": "https://api.mainnet-beta.solana.com"
      }
    }
  }
}
```

Test live over HTTP JSON-RPC 2.0:
```bash
curl -sS -X POST https://tailguard.fableim.lol/api/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"tailguard_audit_solana_token","arguments":{"address":"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"}}}'
```
