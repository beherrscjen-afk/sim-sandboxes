# Darkzone Market v1

The first version of the market simulator. I kept it as a separate app so I could compare the original terminal layout and controller design with the current version. It runs a fictional economy for three goods: keycards, tactical cores, and medical supplies.

The TypeScript engine handles multiple price levels, partial fills, and cancellations. Resting bids reserve cash and keep their original tax rate when a shock changes the rate for new orders. The controller owns the command queue and publishes snapshots for the React panels, with order entry available even while the clock is paused.

Market makers adjust their quotes as inventory changes. Raiders buy supplies and put loot back on the market after a successful run. The treasury recycles taxes and can provide a limited liquidity backstop. The market also compares Kelly sizing with a more aggressive raid budget using paired random draws.

## Run it

From this directory:

```sh
npm ci
npm run dev
```

Use the language control in the header to switch between Chinese and English without resetting the simulation. The app works with its local policy rules out of the box. An optional browser-side adapter can send simulated market snapshots to a configurable policy endpoint. Its API key field is kept in memory.

## Check or build it

```sh
npm run typecheck:engine
npm test
npm run build
npm run preview
```

The tests cover order priority, reservations, tax changes and conservation under stacked shocks. The Vite build uses relative asset URLs, so the contents of `dist/` can be served from a static subdirectory.
