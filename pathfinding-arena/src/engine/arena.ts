import { diffGridCells } from './grid';
import { PathSolver, createSolver } from './solvers';
import {
  ALGORITHM_IDS,
  AlgorithmId,
  ArenaRankings,
  GridMap,
  SolverSnapshot,
} from './types';

export interface ArenaState {
  readonly grid: GridMap;
  readonly snapshots: Readonly<Record<AlgorithmId, SolverSnapshot>>;
  readonly allFinished: boolean;
  readonly anyRunning: boolean;
  readonly rankings: ArenaRankings;
}

export interface ArenaEditOptions {
  readonly autoReplan?: boolean;
  readonly forceRestart?: boolean;
}

export interface PathfindingArena {
  getState(): ArenaState;
  stepAll(): ArenaState;
  runAllToCompletion(maxSteps?: number): ArenaState;
  resetAll(nextGrid?: GridMap): ArenaState;
  applyGridEdit(newGrid: GridMap, options?: ArenaEditOptions): ArenaState;
  replanAll(newGrid?: GridMap): ArenaState;
}

export function createArena(initialGrid: GridMap): PathfindingArena {
  return new SynchronizedArena(initialGrid);
}

class SynchronizedArena implements PathfindingArena {
  private grid: GridMap;
  private readonly solvers: Record<AlgorithmId, PathSolver>;

  constructor(initialGrid: GridMap) {
    this.grid = initialGrid;
    this.solvers = {
      astar: createSolver('astar', initialGrid),
      dijkstra: createSolver('dijkstra', initialGrid),
      bfs: createSolver('bfs', initialGrid),
      greedy: createSolver('greedy', initialGrid),
    };
  }

  getState(): ArenaState {
    const snapshots = {
      astar: this.solvers.astar.getSnapshot(),
      dijkstra: this.solvers.dijkstra.getSnapshot(),
      bfs: this.solvers.bfs.getSnapshot(),
      greedy: this.solvers.greedy.getSnapshot(),
    };
    return buildArenaState(this.grid, snapshots);
  }

  stepAll(): ArenaState {
    for (const alg of ALGORITHM_IDS) {
      this.solvers[alg].step();
    }
    return this.getState();
  }

  runAllToCompletion(maxSteps?: number): ArenaState {
    const limit = maxSteps ?? this.grid.width * this.grid.height * 4 + 16;
    let ticks = 0;
    while (ticks < limit) {
      const state = this.getState();
      if (state.allFinished) {
        return state;
      }
      this.stepAll();
      ticks++;
    }
    return this.getState();
  }

  resetAll(nextGrid?: GridMap): ArenaState {
    if (nextGrid) {
      this.grid = nextGrid;
    }
    for (const alg of ALGORITHM_IDS) {
      this.solvers[alg].reset(this.grid);
    }
    return this.getState();
  }

  applyGridEdit(newGrid: GridMap, options?: ArenaEditOptions): ArenaState {
    const changedIndices = diffGridCells(this.grid, newGrid);
    this.grid = newGrid;

    const autoReplan = options?.autoReplan ?? false;
    for (const alg of ALGORITHM_IDS) {
      if (autoReplan) {
        this.solvers[alg].replan(newGrid, {
          forceRestart: options?.forceRestart,
          changedIndices,
        });
      } else {
        this.solvers[alg].markStale(newGrid);
      }
    }
    return this.getState();
  }

  replanAll(newGrid?: GridMap): ArenaState {
    if (newGrid) {
      this.grid = newGrid;
    }
    for (const alg of ALGORITHM_IDS) {
      this.solvers[alg].replan(this.grid, { forceRestart: true });
    }
    return this.getState();
  }
}

function buildArenaState(
  grid: GridMap,
  snapshots: Readonly<Record<AlgorithmId, SolverSnapshot>>,
): ArenaState {
  let anyRunning = false;
  for (const alg of ALGORITHM_IDS) {
    if (snapshots[alg].status === 'RUNNING') {
      anyRunning = true;
      break;
    }
  }

  const foundAlgs = ALGORITHM_IDS.filter((alg) => snapshots[alg].status === 'FOUND');
  let optimalCost: number | null = null;
  let minVisited: number | null = null;
  let minSteps: number | null = null;

  for (const alg of foundAlgs) {
    const m = snapshots[alg].metrics;
    if (optimalCost === null || m.totalCost < optimalCost) {
      optimalCost = m.totalCost;
    }
    if (minVisited === null || m.visitedCount < minVisited) {
      minVisited = m.visitedCount;
    }
    if (minSteps === null || m.pathSteps < minSteps) {
      minSteps = m.pathSteps;
    }
  }

  const rankings: ArenaRankings = {
    optimalCost,
    minVisited,
    minSteps,
    costWinners:
      optimalCost === null
        ? []
        : foundAlgs.filter((alg) => snapshots[alg].metrics.totalCost === optimalCost),
    efficiencyWinners:
      minVisited === null
        ? []
        : foundAlgs.filter((alg) => snapshots[alg].metrics.visitedCount === minVisited),
    stepWinners:
      minSteps === null
        ? []
        : foundAlgs.filter((alg) => snapshots[alg].metrics.pathSteps === minSteps),
  };

  return {
    grid,
    snapshots,
    allFinished: !anyRunning,
    anyRunning,
    rankings,
  };
}
