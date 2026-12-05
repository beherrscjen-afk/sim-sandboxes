# Sim Sandboxes

I build small deterministic simulations in the browser so I can watch the state change and try the same inputs again when something looks off. Most of my work here is on the two Darkzone markets.

## Darkzone Market

I wanted an order book I could trade against, then put under pressure by draining cash, raising taxes or making supplies harder to find. The current market has three books on one integer ledger. Cash and stock are reserved before they can be spent, and each resting order carries the tax rate it was placed with. Integer amounts make it possible to reconcile every balance after a fill, even when orders are partially filled or cancelled.

Click a bid or ask to set a limit price, or move one unit inside the spread. MAX accounts for tax on limit buys and checks available depth for market orders. You can dial each shock up or down. Lowering the money supply only works if agents have enough unreserved cash to cover the whole reduction. Open orders keep their reserves.

The agents follow deterministic local rules by default. An optional OpenAI-compatible endpoint can suggest a single quote adjustment, capped at 20 basis points in either direction. I'd like to try giving several agents their own model-driven strategies and see how they trade when liquidity dries up.

## Darkzone Market v1

This earlier implementation has its own assets and terminal layout. I kept it so I could compare how the two versions queue orders, track fills and show the results in React.

## Smaller sandboxes

**Visual CPU Sandbox** lets you assemble a short program and step through it, following a value from a register to RAM or the pixel display.

**Pathfinding Arena** runs four algorithms on the same grid. You can edit the terrain and compare the new routes, or reuse a seed to return to the original map.

**Orderbook Micro** is an early zero-dependency prototype I wrote before the full market simulators. It does one thing in a single HTML file. Change the size of a market sell order to see which bids fill and how much goes unsold.

## Run locally

The first four apps use Vite and let you switch between English and Chinese. With Node.js 24, run the commands below in the app's directory. Each has its own lockfile and runs its tests with `npm test`.

Orderbook Micro has a Chinese interface and opens offline. It needs Node.js only for the tests. Run `node test_orderbook.mjs` in `orderbook-micro/`.

| Project | What it does | Start |
| --- | --- | --- |
| [Darkzone Market](darkzone-market/) | A three-asset exchange with macro shocks | `npm ci && npm run dev` |
| [Darkzone Market v1](darkzone-market-v1/) | The earlier standalone market prototype | `npm ci && npm run dev` |
| [Visual CPU Sandbox](visual-cpu-sandbox/) | Step through assembly and watch memory change | `npm ci && npm run dev` |
| [Pathfinding Arena](pathfinding-arena/) | Compare routes on changing terrain | `npm ci && npm run dev` |
| [Orderbook Micro](orderbook-micro/) | Sell into three fixed bid levels | Open `index.html` locally |

## Private Systems & Tooling

- **AI Workflow & Knowledge Base:** Maintain a Git-backed Markdown knowledge base shared across multiple AI assistants, with explicit context-handoff, staging, and approval rules, plus a tested JavaScript exporter that pins each snapshot to exact Git commits.
- **Source Verification Toolkit:** Built Python and JavaScript research utilities that track what was actually read, separate primary evidence from summaries and metadata, and preserve decision rationale, covered by regression tests for source handling, workflow routing, and feedback replay.
- **Course Progress & Migration:** Designed a checkpoint-based course tracker so new sessions can resume from the last confirmed state, later migrated into the shared knowledge base with original Git history preserved.
