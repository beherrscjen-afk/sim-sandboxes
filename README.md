# Pathfinding & Dynamic Terrain Arena

A deterministic, zero-floating-point multi-algorithm pathfinding visualizer and tactical terrain bench. Watch **A\***, **Dijkstra**, **BFS**, and **Greedy Best-First** race side by side on identical weighted grids, paint swamps or drop walls mid-run, and inspect exact cost vs. scan efficiency tradeoffs in real time.

## Key Features

- **Pure Deterministic Engine (`src/engine/`)**: Zero React or DOM dependencies (`ES2022`-only via `tsconfig.engine.json`). All terrain weights (`Empty = 1`, `Swamp = 5`, `Wall = impassable`), Manhattan heuristics, and path totals use exact integer arithmetic.
- **2×2 Synchronized Racing Arena**: Run all four algorithms frame-by-frame in lockstep over the exact same grid with high-contrast neon exploration ripples, frontier rings, and golden trajectories.
- **Single Precision Map Editor**: Expand into a full-viewport canvas to paint walls, lay high-resistance swamp zones (`×5`), erase tiles, and drag the Start (`S`) and Goal (`G`) nodes directly.
- **Live Dynamic Replanning**: Edit terrain during an active race or across a completed path, then trigger synchronized replanning (`Replan`) across all four engines without resetting the map.
- **Reproducible Seeded Presets**:
  - **Classic Maze**: Iterative Recursive Backtracker spanning maze (`weight = 1`).
  - **Swamp Trap**: Highlights how unweighted BFS and Greedy cut straight across heavy swamp (`cost = 5`) while A\* and Dijkstra route around the dry flank at dramatically lower cost.
  - **Dual Bottleneck**: Multi-chamber choke points with deceptive concave pockets and swampy lower passes.
  - **Random Battlefield**: Seeded tactical obstacles and swamp clusters with guaranteed connectivity.
- **Instant EN / ZH Bilingual HUD**: Auto-detects browser locale (`zh*` defaults to Chinese; otherwise English) and toggles live without resetting the current map or simulation progress.

## Algorithm Comparison

| Algorithm | Selection Rule | Weighted Optimal? | Unweighted Min Steps? | Behavior Highlights |
| :--- | :--- | :---: | :---: | :--- |
| **A\* (Manhattan)** | `f = g + h` (`h = \|dx\| + \|dy\|`) | **Yes** | **Yes** | Finds global minimum integer cost while scanning significantly fewer nodes than Dijkstra. |
| **Dijkstra** | `min g` (uniform cost) | **Yes** | **Yes** | Expands equidistant cost contours; guaranteed minimum cost at higher scan count. |
| **BFS** | FIFO hop queue | No | **Yes** | Minimizes step count only; ignores `×5` swamp penalties and incurs high traversal cost. |
| **Greedy Best-First** | `min h` (heuristic only) | No | No | Charges straight toward Goal; fast in open space, easily lured into traps and swamps. |

## Project Structure

```text
src/
  engine/              # Pure ES2022 deterministic grid, seeded presets, solvers & arena
    types.ts
    prng.ts
    heap.ts
    grid.ts
    presets.ts
    solvers.ts
    arena.ts
    index.ts
  ui/                  # Dark tactical HUD, HiDPI Canvas 2D renderer & EN/ZH i18n
    i18n.ts
    components/
    styles/
tests/                 # Vitest suites covering engine, presets, arena rankings & i18n
```

## Local Development & Verification

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Verify pure ES2022 engine isolation (no DOM/React types)
npm run typecheck:engine

# Run full TypeScript check
npm run typecheck

# Run automated unit tests
npm test

# Build static production bundle (configured with base: './')
npm run build

# Preview production bundle locally
npm run preview
```
