# Darkzone Market

A fictional three-asset exchange built to see what happens to an order book when money, inventory and confidence change at the same time. The terminal runs entirely in the browser. I kept the engine separate from React so the same simulation can run from a test or a Node script.

## Run it

Use Node.js 24. From this directory:

```sh
npm ci
npm run dev
```

```sh
npm run check:engine
npm test
npm run build
npm run preview
```

The production build goes to `dist/`. Its relative asset paths also work when it is served from a repository subdirectory.

## Using the terminal

Click an ask to draft a buy at that price, or click a bid to draft a sell. The lightning button moves a quote one unit inside the spread when there is room. MAX includes per-unit tax for limit buys and walks the actual book for market orders. It is a preview of the available size at that moment. You still submit the order yourself.

You can trade, cancel orders and adjust shocks while the simulation is paused. The terminal picks Chinese for a browser language beginning with `zh` and English otherwise. The language switch keeps your run, draft and event history in place.

## How the simulation works

- Orders match by price, then arrival time. Fills use the resting price. The ledger holds cash or inventory until a limit order fills or is cancelled, including the tax rate in force when it was placed. All transactions use whole currency units. Per-unit tax rounds up so splitting a fill cannot change the total tax.
- Market makers replenish quotes, traders react to price moves, and raiders buy and consume a fixed basket for a chance at loot. Taxes cycle back to agents. The public reserve can fund a dry book for a while and can run out. The clock keeps going in that case.
- Each macro control has four levels, including zero. Lowering money supply retires a tranche from free agent cash. If the full amount cannot be collected, the level and balances stay as they were. A tax change only affects new orders.
- The Kelly and aggressive strategies use matched raid opportunities and outcomes in separate virtual accounts. Both start with the same funds and use the same after-tax payout model. The comparison deliberately leaves out slippage and market impact.

The engine tests reconcile cash, stock and frozen balances under repeated shocks. Prices in the chart describe this fictional economy. The model is small enough to inspect and comes with no claim about real market behavior.

## LLM Policy Hub

The default policy is a deterministic local rule. To try a remote model, enter a full OpenAI-compatible Chat Completions URL, a model ID and an API key in the policy dialog. The endpoint needs to accept browser requests from your deployment. Use HTTPS or a loopback HTTP address for a local test.

You can copy `.env.example` to `.env.local` for optional endpoint and model defaults. Those values are visible in the browser bundle. Enter the key in the running app, where it stays in memory. Leave the form without a key to keep the local policy.

The adapter sends prices, inflation and liquidity at most once per minute. It accepts a single integer quote adjustment of at most 20 basis points in either direction. An invalid reply, request failure or timeout brings it back to local rules. I exercised this with a local mock endpoint. Real providers are still subject to their own browser access rules.

Charts use [TradingView Lightweight Charts™](https://www.tradingview.com/). Third-party notices ship with the static build.
