export type TerrainType = 'empty' | 'swamp' | 'wall';

export const TERRAIN_WEIGHT: Readonly<Record<TerrainType, number>> = {
  empty: 1,
  swamp: 5,
  wall: 0,
};

export interface GridCoord {
  readonly x: number;
  readonly y: number;
}

export interface GridMap {
  readonly width: number;
  readonly height: number;
  readonly cells: readonly TerrainType[];
  readonly start: GridCoord;
  readonly goal: GridCoord;
}

export type AlgorithmId = 'astar' | 'dijkstra' | 'bfs' | 'greedy';

export const ALGORITHM_IDS: readonly AlgorithmId[] = [
  'astar',
  'dijkstra',
  'bfs',
  'greedy',
];

export type SolverStatus = 'RUNNING' | 'FOUND' | 'NO_PATH';

export type PresetMapId =
  | 'classic-maze'
  | 'swamp-trap'
  | 'dual-bottleneck'
  | 'random-battlefield';

export const PRESET_MAP_IDS: readonly PresetMapId[] = [
  'classic-maze',
  'swamp-trap',
  'dual-bottleneck',
  'random-battlefield',
];

export interface SolverMetrics {
  readonly visitedCount: number;
  readonly openCount: number;
  readonly pathSteps: number;
  readonly totalCost: number;
  readonly stepsExecuted: number;
  readonly replanCount: number;
}

export interface SolverSnapshot {
  readonly algorithm: AlgorithmId;
  readonly status: SolverStatus;
  readonly current: GridCoord | null;
  readonly openIndices: readonly number[];
  readonly visitedIndices: readonly number[];
  readonly visitStepByIndex: Int32Array;
  readonly openMaskByIndex: Uint8Array;
  readonly path: readonly GridCoord[];
  readonly pathIndices: readonly number[];
  readonly metrics: SolverMetrics;
  readonly stale: boolean;
}

export interface PresetOptions {
  readonly width?: number;
  readonly height?: number;
  readonly seed?: number;
}

export interface ReplanOptions {
  readonly forceRestart?: boolean;
  readonly changedIndices?: readonly number[];
}

export interface ArenaRankings {
  readonly optimalCost: number | null;
  readonly minVisited: number | null;
  readonly minSteps: number | null;
  readonly costWinners: readonly AlgorithmId[];
  readonly efficiencyWinners: readonly AlgorithmId[];
  readonly stepWinners: readonly AlgorithmId[];
}
