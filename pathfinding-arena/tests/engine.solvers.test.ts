import { describe, expect, it } from 'vitest';
import {
  computePathCost,
  createGrid,
  moveGoal,
  moveStart,
  setTerrain,
} from '../src/engine/grid.ts';
import { createSolver } from '../src/engine/solvers.ts';
import { ALGORITHM_IDS, AlgorithmId } from '../src/engine/types.ts';

function runSolver(algorithm: AlgorithmId, grid: ReturnType<typeof createGrid>) {
  const solver = createSolver(algorithm, grid);
  return solver.runToCompletion();
}

describe('Pathfinding solvers', () => {
  it('matches minimum step count across BFS, Dijkstra, and A* on unweighted grids', () => {
    let grid = createGrid(9, 7, 'empty', { x: 1, y: 3 }, { x: 7, y: 3 });
    // Vertical wall forcing a detour around y=1 or y=5
    for (let y = 1; y <= 5; y++) {
      grid = setTerrain(grid, 4, y, 'wall');
    }

    const astar = runSolver('astar', grid);
    const dijkstra = runSolver('dijkstra', grid);
    const bfs = runSolver('bfs', grid);
    const greedy = runSolver('greedy', grid);

    for (const snap of [astar, dijkstra, bfs, greedy]) {
      expect(snap.status).toBe('FOUND');
      expect(snap.path[0]).toEqual(grid.start);
      expect(snap.path[snap.path.length - 1]).toEqual(grid.goal);
      expect(snap.metrics.pathSteps).toBe(snap.path.length - 1);
      expect(snap.metrics.totalCost).toBe(computePathCost(grid, snap.path));
      expect(Number.isInteger(snap.metrics.totalCost)).toBe(true);
    }

    // Start (1,3) -> Goal (7,3) detouring around wall at x=4, y=1..5 via y=0 or y=6:
    // horizontal = 6, vertical out-and-back = 3 + 3 = 6 => 12 exact minimum steps.
    expect(astar.metrics.pathSteps).toBe(12);
    expect(dijkstra.metrics.pathSteps).toBe(12);
    expect(bfs.metrics.pathSteps).toBe(12);
    expect(astar.metrics.totalCost).toBe(12);
    expect(dijkstra.metrics.totalCost).toBe(12);
    expect(bfs.metrics.totalCost).toBe(12);
  });

  it('finds strictly lower integer cost on swamp-weighted maps with A* and Dijkstra than BFS', () => {
    // 9x5 map: straight horizontal bridge (x=2..6, y=2) is swamp (weight 5),
    // while upper detour via y=0 (x=1..7) is all empty (weight 1).
    let grid = createGrid(9, 5, 'empty', { x: 1, y: 2 }, { x: 7, y: 2 });
    for (let x = 2; x <= 6; x++) {
      grid = setTerrain(grid, x, 2, 'swamp');
    }
    // Block the row y=1 except ends x=1 and x=7 so BFS takes straight 6-step swamp (cost = 5*5+1 = 26)
    // while detour along y=0 is 10 steps all empty (cost = 10).
    for (let x = 2; x <= 6; x++) {
      grid = setTerrain(grid, x, 1, 'wall');
      grid = setTerrain(grid, x, 3, 'wall');
    }

    const astar = runSolver('astar', grid);
    const dijkstra = runSolver('dijkstra', grid);
    const bfs = runSolver('bfs', grid);
    const greedy = runSolver('greedy', grid);

    expect(astar.status).toBe('FOUND');
    expect(dijkstra.status).toBe('FOUND');
    expect(bfs.status).toBe('FOUND');
    expect(greedy.status).toBe('FOUND');

    // BFS minimizes raw steps -> straight through swamp
    expect(bfs.metrics.pathSteps).toBe(6);
    expect(bfs.metrics.totalCost).toBe(26);

    // Greedy also heads straight across swamp
    expect(greedy.metrics.totalCost).toBe(26);

    // A* and Dijkstra take the 10-step dry detour (cost = 10 < 26)
    expect(astar.metrics.pathSteps).toBe(10);
    expect(dijkstra.metrics.pathSteps).toBe(10);
    expect(astar.metrics.totalCost).toBe(10);
    expect(dijkstra.metrics.totalCost).toBe(10);
    expect(astar.metrics.totalCost).toBeLessThan(bfs.metrics.totalCost);
  });

  it('terminates safely with NO_PATH and zero infinite loop when completely sealed', () => {
    let grid = createGrid(7, 5, 'empty', { x: 1, y: 2 }, { x: 5, y: 2 });
    for (let y = 0; y < 5; y++) {
      grid = setTerrain(grid, 3, y, 'wall');
    }

    for (const alg of ALGORITHM_IDS) {
      const snap = runSolver(alg, grid);
      expect(snap.status).toBe('NO_PATH');
      expect(snap.path).toEqual([]);
      expect(snap.metrics.pathSteps).toBe(0);
      expect(snap.metrics.totalCost).toBe(0);
      expect(snap.metrics.openCount).toBe(0);
    }
  });

  it('executes deterministically step-by-step and matches full run', () => {
    let grid = createGrid(9, 7, 'empty', { x: 1, y: 1 }, { x: 7, y: 5 });
    grid = setTerrain(grid, 3, 0, 'wall');
    grid = setTerrain(grid, 3, 1, 'wall');
    grid = setTerrain(grid, 3, 2, 'wall');
    grid = setTerrain(grid, 4, 2, 'swamp');

    for (const alg of ALGORITHM_IDS) {
      const stepped = createSolver(alg, grid);
      expect(stepped.getSnapshot().status).toBe('RUNNING');
      let guard = 0;
      while (stepped.getSnapshot().status === 'RUNNING' && guard < 500) {
        stepped.step();
        guard++;
      }
      const full = createSolver(alg, grid).runToCompletion();
      expect(stepped.getSnapshot().status).toBe('FOUND');
      expect(stepped.getSnapshot().path).toEqual(full.path);
      expect(stepped.getSnapshot().metrics).toEqual(full.metrics);
    }
  });

  it('replans accurately when walls block a found path or start/goal move', () => {
    let grid = createGrid(9, 5, 'empty', { x: 1, y: 2 }, { x: 7, y: 2 });

    const solvers = ALGORITHM_IDS.map((alg) => createSolver(alg, grid));
    for (const solver of solvers) {
      const first = solver.runToCompletion();
      expect(first.status).toBe('FOUND');
      expect(first.metrics.pathSteps).toBe(6);
    }

    // Place a wall right in the middle of the straight line path (x=4, y=2)
    grid = setTerrain(grid, 4, 2, 'wall');
    for (const solver of solvers) {
      const replannedStart = solver.replan(grid);
      expect(replannedStart.status).toBe('RUNNING');
      expect(replannedStart.metrics.replanCount).toBe(1);
      const after = solver.runToCompletion();
      expect(after.status).toBe('FOUND');
      expect(after.metrics.pathSteps).toBe(8);
      expect(after.path.some((p) => p.x === 4 && p.y === 2)).toBe(false);
    }

    // Also verify moving start & goal and sealing completely
    grid = moveStart(grid, { x: 0, y: 0 });
    grid = moveGoal(grid, { x: 8, y: 4 });
    const astar = solvers[0];
    astar.replan(grid);
    const movedSnap = astar.runToCompletion();
    expect(movedSnap.status).toBe('FOUND');
    expect(movedSnap.path[0]).toEqual({ x: 0, y: 0 });
    expect(movedSnap.path[movedSnap.path.length - 1]).toEqual({ x: 8, y: 4 });

    // Completely wall off the goal
    grid = setTerrain(grid, 7, 4, 'wall');
    grid = setTerrain(grid, 8, 3, 'wall');
    astar.replan(grid);
    const blocked = astar.runToCompletion();
    expect(blocked.status).toBe('NO_PATH');
  });

  it('continues mid-run smoothly when wall is placed ahead of active frontier and replans when frontier is touched', () => {
    const grid = createGrid(15, 7, 'empty', { x: 1, y: 3 }, { x: 13, y: 3 });
    const astar = createSolver('astar', grid);

    // Step only twice (near start x=1..2)
    astar.step();
    astar.step();
    const before = astar.getSnapshot();
    expect(before.status).toBe('RUNNING');
    const visitedBefore = before.metrics.visitedCount;

    // Wall placed far ahead at (10, 3) has not been visited or opened yet -> preserves frontier
    const gridAheadWall = setTerrain(grid, 10, 3, 'wall');
    const midSnap = astar.replan(gridAheadWall);
    expect(midSnap.status).toBe('RUNNING');
    expect(midSnap.metrics.visitedCount).toBe(visitedBefore);
    const finalAhead = astar.runToCompletion();
    expect(finalAhead.status).toBe('FOUND');
    expect(finalAhead.path.some((p) => p.x === 10 && p.y === 3)).toBe(false);
    expect(finalAhead.metrics.totalCost).toBe(computePathCost(gridAheadWall, finalAhead.path));

    // Now place a wall ON a visited cell (e.g., (2, 3)) -> forces full accurate restart
    const gridBehindWall = setTerrain(gridAheadWall, 2, 3, 'wall');
    const resetSnap = astar.replan(gridBehindWall);
    expect(resetSnap.status).toBe('RUNNING');
    expect(resetSnap.metrics.stepsExecuted).toBe(0);
    const finalBehind = astar.runToCompletion();
    expect(finalBehind.status).toBe('FOUND');
    expect(finalBehind.path.some((p) => p.x === 2 && p.y === 3)).toBe(false);
    expect(finalBehind.metrics.totalCost).toBe(computePathCost(gridBehindWall, finalBehind.path));
  });
});
