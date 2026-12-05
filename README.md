# Sim Sandboxes

I keep this collection for small deterministic simulations and experiments with interactive systems. The browser makes a useful workbench for them. I can see a state change as it happens and replay the same inputs when something looks off.

I also keep a private knowledge system in Markdown, with a small JavaScript sync script. It brings together learning notes and research checks that used to live in a separate repository, now archived.

## Darkzone Market

I wanted an order book I could trade against, then put under pressure by draining cash, raising taxes or making supplies harder to find. The current market has three books on one integer ledger. Cash and stock are reserved before they can be spent, and each resting order carries the tax rate it was placed with. Integer amounts make it possible to reconcile every balance after a fill, even when orders are partially filled or cancelled.

You can price an order from a book level, step inside the spread, or size from available funds and depth. Macro controls run in both directions. Money comes out of available agent balances only if there is enough to retire the full tranche, which keeps frozen orders intact.

The agents currently run on deterministic local rules. The optional policy adapter accepts an OpenAI-compatible endpoint and only allows a small quote adjustment. I'd like to use it as the starting point for testing how several model-driven agents behave when liquidity dries up. The current experiment is deliberately narrower, with one bounded policy input and deterministic matching.

## Darkzone Market v1

The earlier market is a separate prototype with its own assets and terminal layout. I kept it around to compare how its controller, shared command queue and React panels organize matching state with the newer implementation.

## Visual CPU Sandbox

A small assembler and CPU you can step through in the browser. The register view, RAM grid and pixel output make it easier to follow where a value goes after each instruction.

## Pathfinding Arena

Four pathfinding algorithms run against the same grid. Change the terrain while they run to see what they replan and how much ground they cover. A shared seed makes runs easier to compare.

## Run locally

Each project has its own lockfile and tests. Use Node.js 24 and run the commands in that project's directory.

| Project | What it does | Start |
| --- | --- | --- |
| [Darkzone Market](darkzone-market/) | A three-asset exchange with macro shocks | `npm ci && npm run dev` |
| [Darkzone Market v1](darkzone-market-v1/) | The earlier standalone market prototype | `npm ci && npm run dev` |
| [Visual CPU Sandbox](visual-cpu-sandbox/) | Step through assembly and watch memory change | `npm ci && npm run dev` |
| [Pathfinding Arena](pathfinding-arena/) | Compare routes on changing terrain | `npm ci && npm run dev` |
