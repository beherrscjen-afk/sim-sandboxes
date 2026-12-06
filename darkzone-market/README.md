# Darkzone Market

Darkzone Market is a headless trading game about buying, selling, and making room for the next supply drop. Seven fictional goods share one market. Every 24 ticks you can use supplies to prepare for the next drop or rest and keep your stock. Goods bought on the market can be used or exchanged immediately and can be resold after 24 ticks.

Most of the market comes from 240 local traders with different budgets, stock, and shopping habits. Traders check the market at staggered intervals and often leave their orders alone. A separate recovery account buys a limited amount of stock at low prices. Its trades have a separate volume and last price so clearance sales do not overwrite the regular market close.

## Run it

Use Node.js 24.

```sh
npm ci
npm run cli:play -- --lang en
npm run cli:report -- --lang zh --mock-ai
```

`cli:play` starts paused in sandbox mode. Type `help`, or type the localized help command shown at launch. Inspect `market`, `warehouse`, and `contacts` before you trade. English commands accept catalog IDs such as `field_medkit` or a quoted display name such as `"Field medkit"`. Localized names work too. Switch languages during a session with `lang en` or `lang zh`.

```text
market
warehouse
buy field_medkit 2 550
sell field_medkit 1
list weapon_parts 2 790
barter barter_ap_ammo
organize
advance 24
```

`--mode challenge` starts a 360-tick run using a fixed seed. Use `--seed <number>` to select a different reproducible run. A tick is 2.5 seconds at 1×. The clock supports 0.5×, 1×, 1.5×, 2×, 5× and paused stepping. The sandbox allows manual contact refresh. Players in either mode can trigger market events or adjust taxes. A challenge replay records manual intervention.

The `replay <new-path>` command writes JSON to a new file. Existing files are left alone. See [protocol.md](docs/protocol.md) for the engine, event cursor, and replay contracts.

## Market rules

The public buyer has a finite budget and keeps some recovered goods in a public warehouse. The player can invoke a capital levy, attrition, a state warehouse sale, a temporary tax or a targeted shortage. These interventions mark a challenge as manually adjusted.

Transactions use integer prices, quantities, and balances. The book matches at the resting order's price, then by arrival order at the same price. Each unit's tax rounds up, and a listing keeps its original tax rate. Sales fund the seller from the buyer's cash. Even system recovery draws from a finite public balance.

Preparation purchases are consumed immediately. For a participant sale to a preparation buyer, the treasury can return 60% of the lower of the actual unit price and the official reference, multiplied by the number of units. After completing preparation, the buyer can receive 40% of the eligible market spend, including buyer tax, capped at 1,200. Emergency purchases do not receive a rebate. Both payments use available treasury cash and can pay less when funds run low.

The player warehouse is a two-dimensional grid with rotatable items. The staging backpack, warehouse, and listings share the same space allowance. A listing frees its physical grid placement, while the eventual sale frees its share of the allowance. If a cancellation cannot fit its goods back into the grid, the listing remains in place.

New listings must fall in the current range and pay an upfront fee. Quotes above the reference price can reach progressively more expensive fee brackets. Existing listings keep their price and tax treatment when the reference moves.

## Web frontend (`web/`)

The official tactical web terminal lives in [`web/`](web/), built with Vite, React, and TypeScript directly against the compiled [`dist/index.js`](dist/index.js) and [`dist/index.d.ts`](dist/index.d.ts) contract.

```sh
npm ci
npm run build
cd web
npm ci
npm run dev
```

For production static output configured for GitHub Pages (`/sim-sandboxes/`), run `npm run build` inside `web/` (or `npm run preview` to preview locally). On Windows, double-click [`web/start-web.bat`](web/start-web.bat) after building to launch the production static app locally.

## Local browser playtest

After `npm ci` and `npm run build`, double-click `playtest/start-playtest.bat` on Windows. You can also run `node playtest/launch.mjs` from the project directory. The launcher uses local Node.js and opens a Chinese-first page on loopback. Repeating the launch reuses the existing service. Copying the launcher alone to the desktop will break the project-relative paths. Use a desktop shortcut that targets the project script.

The page uses the compiled headless API and keeps the simulation in your tab. It starts paused. Switch language during a run, drag or click to move stock, click a commodity to inspect the depth bands, or export a replay. The xAI Grok panel exposes an offline Mock option for the next run. Live calls run in the Node tools.

## Connect to xAI Grok

`--mock-ai` adds a local deterministic trader to either CLI. Benchmarking defaults to **xAI Grok integration · Local Mock fallback**. For a live trial, set `XAI_API_KEY` in the shell environment and run

```sh
npm run cli:play -- --live-ai --lang en
npm run cli:benchmark -- --seed 42 --live-ai
```

The default xAI preset sends Chat Completions requests to `https://api.x.ai/v1/chat/completions` using `grok-4.7`. The model and base URL can be overridden with `MARKET_AI_MODEL` and `MARKET_AI_BASE_URL`. Set `OPENAI_API_KEY` and specify a model to use an alternative compatible provider. If credentials are missing, the live play request falls back to Mock and the benchmark prints its Mock results. Keep keys in the Node environment. [xAI model documentation](https://docs.x.ai/developers/models/grok-4.7)

The adapter samples at most once per 24 simulation ticks. It sends a limited market view and never includes the human player's inventory. A timeout, malformed reply, or unsupported command simply skips that turn. The engine enforces a restricted set of commands for the model trader. Event triggers, tax changes, and contact refreshes are human-only controls.

## Develop

```sh
npm run check:engine
npm test
npm run test:replay
npm run test:scenarios
npm run test:stress
npm run build
npm run cli:benchmark -- --seed 42
```

The build emits ES modules and TypeScript declarations in `dist/`, with zero runtime dependencies. The public entry point exports the English and Chinese dictionaries for hosts that render their own interface. The project keeps links to its earlier implementations in [history.md](docs/history.md).

The benchmark compares passive supply, passive rest, active trading and the optional mock trader in matched seeds. Add `--live-ai` to run a separate opt-in provider trial with a configured API key.
