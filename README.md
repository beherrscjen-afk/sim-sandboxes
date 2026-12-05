# Darkzone Market Sim (`darkzone-market-sim-ag`)

A deterministic, real-order-book extraction-economy & macro policy simulator built with **Vite + React + TypeScript**, pairing a strict integer-accounting matching engine with a single-screen dark quantitative terminal and optional **xAI Grok** macro policy integration.

## Key Features

- **Strict Integer Order Book & Ledger (`src/engine/`)**
  - Independent price-time (FIFO) limit order books across 3 tactical darkzone commodities:
    - `RELIC` — **Apex Keycard** (High-Risk Scarce Asset)
    - `CORE` — **Tactical Core** (Mid-Risk Material)
    - `MEDS` — **Combat Stim** (Base Consumable)
  - Supports **Limit** and **Market** orders (multi-level sweeps with immediate remainder cancellation on empty book or insufficient funds), partial fills, order cancellation, and **strict self-trade prevention**.
  - Exact safe-integer arithmetic across cash, escrow freezes, trade taxes, and inventory; **resting buy orders lock the placement-time tax rate** so tax-doubling shocks never strand open orders.
  - Zero React, DOM, or charting dependencies inside `src/engine/` (verified via `npm run typecheck:engine`).

- **Closed-Loop Agent Ecology & Anti-Stall Liquidity**
  - **Market Makers (2 per asset)**: Two-sided quoting with inventory skew (lowering both bid and ask when inventory exceeds target) and stale-order cleanup.
  - **Raiders (6 agents)**: Consume market-bought supplies (`MEDS` + `CORE`, or `RELIC` + `MEDS` for Apex runs) once per expedition, produce loot on extraction success, and adjust farming targets to market scarcity.
  - **Scalpers & Momentum Traders**: Position-capped mean-reversion and trend/panic participants.
  - **Treasury Backstop**: Collects trade taxes, periodically recycles surplus to Raiders, and supplies bounded emergency cash/inventory reserves if a book stalls empty (explicitly reporting `EXHAUSTED` without halting the simulation clock).

- **Kelly Criterion vs. Aggressive Positioning Benchmark**
  - 16 paired cohorts start with identical initial capital (`10,000 CR`), face identical raid opportunity sequences and identical per-pair RNG draws, and **never receive Treasury bailouts**.
  - **Kelly Group**: Sizes positions from net odds after deducting supply overhead and expected trade taxes, skips whenever `edge <= 0`, and caps exposure at `25%`.
  - **Aggressive Group**: Deploys 100% of available raid budget (`85%` loss on failure), demonstrating real-time volatility drag, drawdown, and bankruptcy divergence.

- **Bilingual Quantitative Terminal (`中文 / EN`)**: Auto-detects browser locale (`navigator.language`) and supports instant live switching between Chinese and English UI terminology without resetting the simulation.
- **God-Mode Macro Shocks & Grok AI Policy Governor**
  - Four bounded, stack-capped macro shocks: `QE Mint` (`QE_MINT`), `Loot Drop ÷2` (`DROP_HALVE`), `Trade Tax ×2` (`TAX_DOUBLE`), and `Panic Rumor` (`PANIC_RUMOR`).
  - Integrates `https://api.x.ai/v1/chat/completions` (plus configurable custom Base URL / proxy) with **in-memory-only API key storage**, rate limiting, `runId` stale-response rejection, strict command whitelist validation, and automatic seamless fallback to the deterministic local policy governor when no key is set or when browser CORS / network errors occur.

## Quick Start

```bash
npm install
npm run dev
```

Build and preview the production bundle (`base: './'` configured for GitHub Pages subpaths or Vercel):

```bash
npm run build
npm run preview
```

## Verification & Testing

Run engine isolation typecheck and all automated tests (`vitest`):

```bash
npm run typecheck:engine
npm test
```

Test suites cover:
- `tests/orderBookAndLedger.test.ts`: FIFO price-time priority, multi-level sweeps & price-improvement refunds, self-trade prevention, escrow freeze/unfreeze on cancel, empty-book & budget-capped market orders, locked tax rate settlement across tax shocks, paused manual execution, `runId` stale async Grok callback rejection, and timer/subscriber cleanup.
- `tests/liveness500.test.ts`: 500-tick fixed-seed liveness verifying active volume, price discovery, bounded zero-trade gaps across all 3 assets, CPI inflation windowing (`null` before tick 50), and Kelly dominance.
- `tests/stress10000.test.ts`: 10,000-tick multi-seed (`101`, `2026`, `99999`) stress test stacking all 4 macro shocks while asserting exact cash & inventory conservation, zero negative balances, zero `NaN`/`Infinity`, bounded buffers, and zero leaked timers/subscribers.

## Grok Integration Status

- **Without an API key** (or if browser requests to `api.x.ai` encounter CORS/network blocks), the simulator runs cleanly in `LOCAL` / `LOCAL_FALLBACK` mode using bounded deterministic policy heuristics and logs the fallback reason in the event stream.
- **Live mode (`GROK LIVE`)** activates only after an actual HTTP 2xx completion from the configured Grok endpoint returns a valid whitelisted JSON policy command for the active `runId`.
