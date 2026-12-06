# Darkzone Market

Darkzone Market is a headless trading game about buying, selling, and making room for the next supply drop. Seven fictional goods share one market. A trader can sell into an existing bid, post a listing, or save ingredients for a contact's exchange. Supplies arrive periodically and are skipped when the full drop cannot fit.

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

`--mode challenge` starts a 360-tick run using a fixed seed. Use `--seed <number>` to select a different reproducible run. In both modes, a tick is four seconds at 1× speed, and the clock also supports 2×, 4×, and paused stepping. The sandbox allows manual contact refresh. Players in either mode can trigger market events or adjust taxes. A challenge replay records whether a player triggered a manual market event.

The `replay <new-path>` command writes JSON to a new file. Existing files are left alone. See [protocol.md](docs/protocol.md) for the engine, event cursor, and replay contracts.

## Market rules

Transactions use integer prices, quantities, and balances. The book matches at the resting order's price, then by arrival order at the same price. Each unit's tax rounds up, and a listing keeps its original tax rate. Sales fund the seller from the buyer's cash. Even system recovery draws from a finite public balance.

The player warehouse is a two-dimensional grid with rotatable items. The staging backpack, warehouse, and listings share the same space allowance. A listing frees its physical grid placement, while the eventual sale frees its share of the allowance. If a cancellation cannot fit its goods back into the grid, the listing remains in place.

## Optional model-controlled trader

`--mock-ai` adds a local deterministic trader to either CLI. The core never makes a network request. For an opt-in live trader, configure credentials in the shell environment and use:

```sh
npm run cli:play -- --live-ai --lang en
```

The xAI preset uses `XAI_API_KEY` and `grok-4.7` at `https://api.x.ai/v1`. For other Chat Completions providers, set `OPENAI_API_KEY` and `MARKET_AI_MODEL`, and supply `MARKET_AI_BASE_URL` if your provider uses a custom base URL. Both the model and base URL are also overridable for the xAI preset. Provider availability can vary. See [xAI API pricing and endpoints](https://docs.x.ai/developers/pricing).

The adapter samples at most once per 24 simulation ticks. It sends a limited market view and never includes the human player's inventory. A timeout, malformed reply, or unsupported command simply skips that turn. The engine enforces a restricted set of commands for the model trader. Event triggers, tax changes, and contact refreshes are human-only controls.

## Develop

```sh
npm run check:engine
npm test
npm run test:replay
npm run test:scenarios
npm run test:stress
npm run build
```

The build emits ES modules and TypeScript declarations in `dist/`, with zero runtime dependencies. The public entry point exports the English and Chinese dictionaries for hosts that render their own interface. The project keeps links to its earlier implementations in [history.md](docs/history.md).
