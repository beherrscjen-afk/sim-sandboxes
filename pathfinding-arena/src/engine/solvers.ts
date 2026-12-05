import {
  CARDINAL_DIRS,
  coordsEqual,
  diffGridCells,
  fromIndex,
  getStepCost,
  inBounds,
  manhattanDistance,
  toIndex,
} from './grid';
import { MinHeap } from './heap';
import {
  AlgorithmId,
  GridCoord,
  GridMap,
  ReplanOptions,
  SolverMetrics,
  SolverSnapshot,
  SolverStatus,
} from './types';

interface HeapEntry {
  readonly idx: number;
  readonly priority: number;
  readonly secondary: number;
  readonly g: number;
  readonly seq: number;
}

export interface PathSolver {
  readonly algorithm: AlgorithmId;
  step(): SolverSnapshot;
  runToCompletion(maxSteps?: number): SolverSnapshot;
  getSnapshot(): SolverSnapshot;
  replan(newGrid: GridMap, options?: ReplanOptions): SolverSnapshot;
  markStale(newGrid: GridMap): SolverSnapshot;
  reset(grid?: GridMap): SolverSnapshot;
}

export function createSolver(algorithm: AlgorithmId, initialGrid: GridMap): PathSolver {
  return new DeterministicPathSolver(algorithm, initialGrid);
}

class DeterministicPathSolver implements PathSolver {
  readonly algorithm: AlgorithmId;
  private grid: GridMap;

  private status: SolverStatus = 'RUNNING';
  private startIdx = 0;
  private goalIdx = 0;
  private currentIdx: number | null = null;

  private gScores!: Int32Array;
  private parents!: Int32Array;
  private visitStepByIndex!: Int32Array;
  private openMaskByIndex!: Uint8Array;
  private visitedIndices: number[] = [];
  private pathIndices: number[] = [];

  private heap: MinHeap<HeapEntry>;
  private bfsQueue: number[] = [];
  private bfsHead = 0;
  private nextSeq = 0;

  private stepsExecuted = 0;
  private replanCount = 0;
  private stale = false;

  constructor(algorithm: AlgorithmId, initialGrid: GridMap) {
    this.algorithm = algorithm;
    this.grid = initialGrid;
    this.heap = new MinHeap<HeapEntry>((a, b) => {
      if (a.priority !== b.priority) {
        return a.priority - b.priority;
      }
      if (a.secondary !== b.secondary) {
        return a.secondary - b.secondary;
      }
      return a.seq - b.seq;
    });
    this.initSearchState();
  }

  step(): SolverSnapshot {
    if (this.status !== 'RUNNING') {
      return this.getSnapshot();
    }

    const poppedIdx = this.popNextValidIndex();
    if (poppedIdx === null) {
      this.status = 'NO_PATH';
      this.currentIdx = null;
      return this.getSnapshot();
    }

    this.stepsExecuted += 1;
    this.currentIdx = poppedIdx;
    this.openMaskByIndex[poppedIdx] = 0;
    this.visitStepByIndex[poppedIdx] = this.stepsExecuted;
    this.visitedIndices.push(poppedIdx);

    if (poppedIdx === this.goalIdx) {
      this.pathIndices = this.reconstructPathIndices(this.goalIdx);
      this.status = 'FOUND';
      return this.getSnapshot();
    }

    const currCoord = fromIndex(this.grid.width, poppedIdx);
    const currG = this.gScores[poppedIdx];

    for (let d = 0; d < CARDINAL_DIRS.length; d++) {
      const nx = currCoord.x + CARDINAL_DIRS[d].x;
      const ny = currCoord.y + CARDINAL_DIRS[d].y;
      if (!inBounds(this.grid.width, this.grid.height, nx, ny)) {
        continue;
      }
      const stepCost = getStepCost(this.grid, nx, ny);
      if (stepCost === null) {
        continue;
      }
      const nextIdx = toIndex(this.grid.width, nx, ny);
      if (this.visitStepByIndex[nextIdx] !== -1) {
        continue;
      }
      const candidateG = currG + stepCost;
      this.relaxNeighbor(nextIdx, poppedIdx, candidateG, { x: nx, y: ny });
    }

    if (!this.hasRemainingOpen()) {
      this.status = 'NO_PATH';
      this.currentIdx = null;
    }

    return this.getSnapshot();
  }

  runToCompletion(maxSteps?: number): SolverSnapshot {
    const limit = maxSteps ?? this.grid.width * this.grid.height * 4 + 16;
    let ticks = 0;
    while (this.status === 'RUNNING' && ticks < limit) {
      this.step();
      ticks++;
    }
    return this.getSnapshot();
  }

  replan(newGrid: GridMap, options?: ReplanOptions): SolverSnapshot {
    const forceRestart = options?.forceRestart ?? false;
    const sameShape =
      newGrid.width === this.grid.width && newGrid.height === this.grid.height;
    const sameEndpoints =
      coordsEqual(newGrid.start, this.grid.start) &&
      coordsEqual(newGrid.goal, this.grid.goal);

    const changedIndices =
      sameShape
        ? (options?.changedIndices ?? diffGridCells(this.grid, newGrid))
        : [];

    const canPreservePrefix =
      !forceRestart &&
      this.status === 'RUNNING' &&
      sameShape &&
      sameEndpoints &&
      !this.isPrefixInvalidated(newGrid, changedIndices);

    this.replanCount += 1;
    this.grid = newGrid;
    this.stale = false;

    if (!canPreservePrefix) {
      this.initSearchState();
    }
    return this.getSnapshot();
  }

  markStale(newGrid: GridMap): SolverSnapshot {
    this.grid = newGrid;
    this.stale = true;
    return this.getSnapshot();
  }

  reset(grid?: GridMap): SolverSnapshot {
    if (grid) {
      this.grid = grid;
    }
    this.replanCount = 0;
    this.stale = false;
    this.initSearchState();
    return this.getSnapshot();
  }

  getSnapshot(): SolverSnapshot {
    const width = this.grid.width;
    const openIndices: number[] = [];
    for (let i = 0; i < this.openMaskByIndex.length; i++) {
      if (this.openMaskByIndex[i] === 1) {
        openIndices.push(i);
      }
    }

    const path: GridCoord[] = this.pathIndices.map((idx) => fromIndex(width, idx));
    const pathSteps = path.length > 0 ? path.length - 1 : 0;
    const totalCost =
      this.status === 'FOUND' && this.goalIdx < this.gScores.length
        ? Math.max(0, this.gScores[this.goalIdx])
        : 0;

    const metrics: SolverMetrics = {
      visitedCount: this.visitedIndices.length,
      openCount: openIndices.length,
      pathSteps,
      totalCost,
      stepsExecuted: this.stepsExecuted,
      replanCount: this.replanCount,
    };

    return {
      algorithm: this.algorithm,
      status: this.status,
      current: this.currentIdx !== null ? fromIndex(width, this.currentIdx) : null,
      openIndices,
      visitedIndices: [...this.visitedIndices],
      visitStepByIndex: new Int32Array(this.visitStepByIndex),
      openMaskByIndex: new Uint8Array(this.openMaskByIndex),
      path,
      pathIndices: [...this.pathIndices],
      metrics,
      stale: this.stale,
    };
  }

  private initSearchState(): void {
    const total = this.grid.width * this.grid.height;
    this.startIdx = toIndex(this.grid.width, this.grid.start.x, this.grid.start.y);
    this.goalIdx = toIndex(this.grid.width, this.grid.goal.x, this.grid.goal.y);

    this.gScores = new Int32Array(total).fill(-1);
    this.parents = new Int32Array(total).fill(-1);
    this.visitStepByIndex = new Int32Array(total).fill(-1);
    this.openMaskByIndex = new Uint8Array(total);
    this.visitedIndices = [];
    this.pathIndices = [];
    this.currentIdx = null;
    this.stepsExecuted = 0;
    this.nextSeq = 0;
    this.status = 'RUNNING';

    this.heap.clear();
    this.bfsQueue = [];
    this.bfsHead = 0;

    this.gScores[this.startIdx] = 0;
    this.openMaskByIndex[this.startIdx] = 1;

    if (this.algorithm === 'bfs') {
      this.bfsQueue.push(this.startIdx);
    } else {
      const h = manhattanDistance(this.grid.start, this.grid.goal);
      this.pushHeapEntry(this.startIdx, 0, h);
    }
  }

  private popNextValidIndex(): number | null {
    if (this.algorithm === 'bfs') {
      while (this.bfsHead < this.bfsQueue.length) {
        const idx = this.bfsQueue[this.bfsHead++];
        if (this.visitStepByIndex[idx] === -1) {
          return idx;
        }
      }
      return null;
    }

    while (this.heap.size > 0) {
      const entry = this.heap.pop()!;
      if (this.visitStepByIndex[entry.idx] !== -1) {
        continue;
      }
      if (entry.g !== this.gScores[entry.idx]) {
        continue;
      }
      return entry.idx;
    }
    return null;
  }

  private hasRemainingOpen(): boolean {
    if (this.algorithm === 'bfs') {
      return this.bfsHead < this.bfsQueue.length;
    }
    return this.heap.size > 0;
  }

  private relaxNeighbor(
    nextIdx: number,
    parentIdx: number,
    candidateG: number,
    nextCoord: GridCoord,
  ): void {
    const prevG = this.gScores[nextIdx];

    if (this.algorithm === 'bfs') {
      if (prevG !== -1) {
        return;
      }
      this.gScores[nextIdx] = candidateG;
      this.parents[nextIdx] = parentIdx;
      this.openMaskByIndex[nextIdx] = 1;
      this.bfsQueue.push(nextIdx);
      return;
    }

    if (this.algorithm === 'greedy') {
      if (prevG !== -1) {
        return;
      }
      this.gScores[nextIdx] = candidateG;
      this.parents[nextIdx] = parentIdx;
      this.openMaskByIndex[nextIdx] = 1;
      const h = manhattanDistance(nextCoord, this.grid.goal);
      this.pushHeapEntry(nextIdx, candidateG, h);
      return;
    }

    // Weighted optimal (astar / dijkstra): allow relaxation on strictly smaller g
    if (prevG !== -1 && candidateG >= prevG) {
      return;
    }
    this.gScores[nextIdx] = candidateG;
    this.parents[nextIdx] = parentIdx;
    this.openMaskByIndex[nextIdx] = 1;
    const h =
      this.algorithm === 'astar' ? manhattanDistance(nextCoord, this.grid.goal) : 0;
    this.pushHeapEntry(nextIdx, candidateG, h);
  }

  private pushHeapEntry(idx: number, g: number, h: number): void {
    let priority = g;
    let secondary = 0;

    if (this.algorithm === 'astar') {
      priority = g + h;
      secondary = h;
    } else if (this.algorithm === 'greedy') {
      priority = h;
      secondary = g;
    }

    this.heap.push({
      idx,
      priority,
      secondary,
      g,
      seq: this.nextSeq++,
    });
  }

  private reconstructPathIndices(endIdx: number): number[] {
    const reversed: number[] = [];
    let cursor = endIdx;
    const maxLen = this.grid.width * this.grid.height + 1;
    let guard = 0;

    while (cursor !== -1 && guard < maxLen) {
      reversed.push(cursor);
      if (cursor === this.startIdx) {
        break;
      }
      cursor = this.parents[cursor];
      guard++;
    }
    reversed.reverse();
    return reversed;
  }

  private isPrefixInvalidated(newGrid: GridMap, changedIndices: readonly number[]): boolean {
    if (changedIndices.length === 0) {
      return false;
    }

    for (let i = 0; i < changedIndices.length; i++) {
      const idx = changedIndices[i];
      if (
        this.visitStepByIndex[idx] !== -1 ||
        this.openMaskByIndex[idx] === 1
      ) {
        return true;
      }

      const coord = fromIndex(this.grid.width, idx);
      const oldCost = getStepCost(this.grid, coord.x, coord.y);
      const newCost = getStepCost(newGrid, coord.x, coord.y);
      const becameCheaperOrPassable =
        (oldCost === null && newCost !== null) ||
        (oldCost !== null && newCost !== null && newCost < oldCost);

      if (becameCheaperOrPassable) {
        for (let d = 0; d < CARDINAL_DIRS.length; d++) {
          const nx = coord.x + CARDINAL_DIRS[d].x;
          const ny = coord.y + CARDINAL_DIRS[d].y;
          if (!inBounds(this.grid.width, this.grid.height, nx, ny)) {
            continue;
          }
          const nIdx = toIndex(this.grid.width, nx, ny);
          if (this.visitStepByIndex[nIdx] !== -1) {
            return true;
          }
        }
      }
    }

    return false;
  }
}
