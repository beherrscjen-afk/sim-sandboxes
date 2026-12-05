# Pathfinding Arena

This browser playground runs A*, Dijkstra, breadth-first search and greedy best-first search on the same map. Step all four together to see which nodes they explore, then compare path cost, path length and work done.

## Run it

```sh
npm ci
npm run dev
```

Try Swamp Trap first. Dry ground costs one per step and swamp costs five. Breadth-first search can choose a shorter route that costs more to cross. A* and Dijkstra minimize cost under these rules. Greedy best-first search uses only distance to the goal, so it can reach the goal quickly or get drawn into an expensive route.

The presets use a seed so you can return to the same grid. Edit walls or swamp cells, or move the start and goal. Replan reruns the searches on the edited map. The Chinese and English labels can be switched while a search is running without changing the map or solver state.

## Notes on the code

The grid, seeded map generation, search queues and ranking logic live in a TypeScript engine with no browser dependencies. The React controls and Canvas views use engine snapshots. The four searches share a step clock for comparison. Node counts are useful here, but they are not timing benchmarks.

```sh
npm run typecheck:engine
npm run typecheck
npm test
npm run build
npm run preview
```

The tests cover weighted paths, unreachable goals, terrain edits, seeded presets and the bilingual labels. Vite uses relative asset paths for deployment under a site subdirectory.
