# Sim Sandboxes

## Darkzone Market

The current project is a headless trading simulator with zero runtime dependencies. You trade seven goods alongside 240 locally simulated traders who act at staggered intervals. Prices come from orders and trades. Stock has to fit in a two-dimensional warehouse, and posted listings still count toward its capacity.

The engine uses an integer ledger and price-time priority. You can play a seeded challenge or run an open-ended sandbox, export a replay, and switch the terminal between English and Chinese during play.

An optional trader uses a provider-neutral Chat Completions adapter with an xAI Grok preset. The bundled mock runs locally without credentials. So does the rest of the market.

Open the [project README](darkzone-market/README.md) for the trading commands and the [protocol guide](darkzone-market/docs/protocol.md) for engine integration.

With Node.js 24, run the following from the repository root.

```sh
cd darkzone-market
npm ci
npm run cli:play -- --lang en
npm run cli:report -- --lang zh --seed 42 --mock-ai
```

**GitHub Pages live demo** · Planned. The CLI is available now.

## Private Systems & Tooling

- **AI Workflow & Knowledge Base:** Maintain a Git-backed Markdown knowledge base shared across multiple AI assistants, with explicit context-handoff, staging, and approval rules, plus a tested JavaScript exporter that pins each snapshot to exact Git commits.
- **Source Verification Toolkit:** Built Python and JavaScript research utilities that track what was actually read, separate primary evidence from summaries and metadata, and preserve decision rationale, covered by regression tests for source handling, workflow routing, and feedback replay.
- **Course Progress & Migration:** Designed a checkpoint-based course tracker so new sessions can resume from the last confirmed state, later migrated into the shared knowledge base with original Git history preserved.

## Earlier Experiments & Archives

- [Early Darkzone market prototype](archive/darkzone-market-antigravity-v1/)
- [Three-asset Darkzone market](archive/darkzone-market-codex-v1/)
- [Visual CPU Sandbox](visual-cpu-sandbox/)
- [Pathfinding Arena](pathfinding-arena/)
- [Orderbook Micro](orderbook-micro/)
