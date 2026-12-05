import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GRID_HEIGHT,
  DEFAULT_GRID_WIDTH,
  generatePresetMap,
} from '../src/engine/presets.ts';
import { createSolver } from '../src/engine/solvers.ts';
import { ALGORITHM_IDS, PRESET_MAP_IDS } from '../src/engine/types.ts';

describe('Preset map & maze generators', () => {
  it('generates 100% deterministic maps for identical preset + seed', () => {
    for (const preset of PRESET_MAP_IDS) {
      const a = generatePresetMap(preset, { seed: 2026 });
      const b = generatePresetMap(preset, { seed: 2026 });
      expect(a).toEqual(b);
      expect(a.width).toBe(DEFAULT_GRID_WIDTH);
      expect(a.height).toBe(DEFAULT_GRID_HEIGHT);
    }
  });

  it('produces distinct layouts across different seeds', () => {
    for (const preset of PRESET_MAP_IDS) {
      const mapA = generatePresetMap(preset, { seed: 101 });
      const mapB = generatePresetMap(preset, { seed: 202 });
      expect(mapA.cells).not.toEqual(mapB.cells);
    }
  });

  it('guarantees all 4 presets are solvable across multiple seeds', () => {
    const seeds = [1, 7, 42, 2026];
    for (const preset of PRESET_MAP_IDS) {
      for (const seed of seeds) {
        const grid = generatePresetMap(preset, { seed });
        for (const alg of ALGORITHM_IDS) {
          const snap = createSolver(alg, grid).runToCompletion();
          expect(snap.status).toBe('FOUND');
          expect(snap.metrics.totalCost).toBeGreaterThan(0);
          expect(Number.isInteger(snap.metrics.totalCost)).toBe(true);
        }
      }
    }
  });

  it('builds swamp-trap so weighted optimal algorithms strictly beat BFS on cost', () => {
    for (const seed of [1, 7, 42, 2026]) {
      const grid = generatePresetMap('swamp-trap', { seed });
      const astar = createSolver('astar', grid).runToCompletion();
      const dijkstra = createSolver('dijkstra', grid).runToCompletion();
      const bfs = createSolver('bfs', grid).runToCompletion();

      expect(astar.metrics.totalCost).toBe(dijkstra.metrics.totalCost);
      expect(astar.metrics.totalCost).toBeLessThan(bfs.metrics.totalCost);
      expect(bfs.metrics.pathSteps).toBeLessThan(astar.metrics.pathSteps);
      expect(astar.metrics.visitedCount).toBeLessThanOrEqual(dijkstra.metrics.visitedCount);
    }
  });

  it('builds classic-maze with pure Recursive Backtracker walls and equal unweighted optimal paths', () => {
    const grid = generatePresetMap('classic-maze', { seed: 2026 });
    expect(grid.cells.includes('swamp')).toBe(false);
    expect(grid.cells.includes('wall')).toBe(true);

    const astar = createSolver('astar', grid).runToCompletion();
    const dijkstra = createSolver('dijkstra', grid).runToCompletion();
    const bfs = createSolver('bfs', grid).runToCompletion();

    expect(astar.metrics.pathSteps).toBe(bfs.metrics.pathSteps);
    expect(dijkstra.metrics.pathSteps).toBe(bfs.metrics.pathSteps);
    expect(astar.metrics.totalCost).toBe(astar.metrics.pathSteps);
  });
});
