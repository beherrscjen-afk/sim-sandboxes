import { describe, expect, it } from 'vitest';
import { createArena } from '../src/engine/arena.ts';
import { createGrid, setTerrain } from '../src/engine/grid.ts';
import { generatePresetMap } from '../src/engine/presets.ts';
import { createSolver } from '../src/engine/solvers.ts';
import { ALGORITHM_IDS } from '../src/engine/types.ts';

describe('PathfindingArena & Rankings', () => {
  it('runs all 4 algorithms synchronously on the same map and computes valid rankings', () => {
    const grid = generatePresetMap('swamp-trap', { seed: 2026 });
    const arena = createArena(grid);

    expect(arena.getState().allFinished).toBe(false);
    expect(arena.getState().anyRunning).toBe(true);

    const done = arena.runAllToCompletion();
    expect(done.allFinished).toBe(true);
    expect(done.anyRunning).toBe(false);

    // A* and Dijkstra must tie for optimalCost and strictly beat BFS
    expect(done.rankings.optimalCost).toBe(done.snapshots.astar.metrics.totalCost);
    expect(done.rankings.costWinners).toContain('astar');
    expect(done.rankings.costWinners).toContain('dijkstra');
    expect(done.rankings.costWinners).not.toContain('bfs');

    // Shortest step winner includes BFS (straight across swamp)
    expect(done.rankings.stepWinners).toContain('bfs');

    // No NaN values anywhere in metrics
    for (const alg of ALGORITHM_IDS) {
      const m = done.snapshots[alg].metrics;
      expect(Number.isFinite(m.visitedCount)).toBe(true);
      expect(Number.isFinite(m.openCount)).toBe(true);
      expect(Number.isFinite(m.pathSteps)).toBe(true);
      expect(Number.isFinite(m.totalCost)).toBe(true);
      expect(Number.isFinite(m.stepsExecuted)).toBe(true);
      expect(Number.isFinite(m.replanCount)).toBe(true);
    }
  });

  it('supports mid-run wall drops and one-click replanAll', () => {
    let grid = createGrid(11, 7, 'empty', { x: 1, y: 3 }, { x: 9, y: 3 });
    const arena = createArena(grid);

    // Step twice
    arena.stepAll();
    arena.stepAll();

    // Add a wall right ahead of start at (5, 3) with live autoReplan
    grid = setTerrain(grid, 5, 3, 'wall');
    const mid = arena.applyGridEdit(grid, { autoReplan: true });
    expect(mid.snapshots.astar.metrics.replanCount).toBe(1);

    const finished = arena.runAllToCompletion();
    expect(finished.allFinished).toBe(true);
    for (const alg of ALGORITHM_IDS) {
      expect(finished.snapshots[alg].status).toBe('FOUND');
      expect(finished.snapshots[alg].path.some((p) => p.x === 5 && p.y === 3)).toBe(false);
    }

    // Mark stale on edit when paused/completed, then trigger replanAll
    grid = setTerrain(grid, 5, 2, 'wall');
    grid = setTerrain(grid, 5, 4, 'wall');
    const staleState = arena.applyGridEdit(grid, { autoReplan: false });
    expect(staleState.snapshots.astar.stale).toBe(true);

    const replanned = arena.replanAll();
    expect(replanned.snapshots.astar.stale).toBe(false);
    expect(replanned.snapshots.astar.status).toBe('RUNNING');
    expect(replanned.snapshots.astar.metrics.replanCount).toBe(2);

    const afterReplan = arena.runAllToCompletion();
    for (const alg of ALGORITHM_IDS) {
      expect(afterReplan.snapshots[alg].status).toBe('FOUND');
      expect(afterReplan.snapshots[alg].path.some((p) => p.x === 5 && p.y >= 2 && p.y <= 4)).toBe(false);
    }
  });

  it('maintains A* cost optimality equal to Dijkstra across 25 random weighted battlefields', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const grid = generatePresetMap('random-battlefield', { seed });
      const astar = createSolver('astar', grid).runToCompletion();
      const dijkstra = createSolver('dijkstra', grid).runToCompletion();
      expect(astar.status).toBe('FOUND');
      expect(dijkstra.status).toBe('FOUND');
      expect(astar.metrics.totalCost).toBe(dijkstra.metrics.totalCost);
    }
  });
});
