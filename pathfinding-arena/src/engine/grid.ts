import {
  GridCoord,
  GridMap,
  TERRAIN_WEIGHT,
  TerrainType,
} from './types';

export const CARDINAL_DIRS: readonly GridCoord[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

export function toIndex(width: number, x: number, y: number): number {
  return y * width + x;
}

export function fromIndex(width: number, index: number): GridCoord {
  const y = Math.floor(index / width);
  const x = index - y * width;
  return { x, y };
}

export function coordsEqual(a: GridCoord, b: GridCoord): boolean {
  return a.x === b.x && a.y === b.y;
}

export function inBounds(width: number, height: number, x: number, y: number): boolean {
  return x >= 0 && x < width && y >= 0 && y < height;
}

export function manhattanDistance(a: GridCoord, b: GridCoord): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

export function createGrid(
  width: number,
  height: number,
  fill: TerrainType = 'empty',
  start: GridCoord = { x: 1, y: Math.floor(height / 2) },
  goal: GridCoord = { x: width - 2, y: Math.floor(height / 2) },
): GridMap {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 3 || height < 3) {
    throw new Error(`Invalid grid dimensions: ${width}x${height}`);
  }
  const safeStart = clampCoord(width, height, start);
  let safeGoal = clampCoord(width, height, goal);
  if (coordsEqual(safeStart, safeGoal)) {
    safeGoal = {
      x: safeStart.x === width - 1 ? 0 : width - 1,
      y: safeStart.y,
    };
  }

  const cells: TerrainType[] = new Array<TerrainType>(width * height).fill(fill);
  cells[toIndex(width, safeStart.x, safeStart.y)] = 'empty';
  cells[toIndex(width, safeGoal.x, safeGoal.y)] = 'empty';

  return {
    width,
    height,
    cells,
    start: safeStart,
    goal: safeGoal,
  };
}

export function cloneGrid(grid: GridMap): GridMap {
  return {
    width: grid.width,
    height: grid.height,
    cells: [...grid.cells],
    start: { ...grid.start },
    goal: { ...grid.goal },
  };
}

export function getTerrain(grid: GridMap, x: number, y: number): TerrainType {
  if (!inBounds(grid.width, grid.height, x, y)) {
    return 'wall';
  }
  return grid.cells[toIndex(grid.width, x, y)];
}

/**
 * Returns pure integer traversal cost into (x, y), or null if impassable (wall/out-of-bounds).
 * Start and goal cells always have cost 1.
 */
export function getStepCost(grid: GridMap, x: number, y: number): number | null {
  if (!inBounds(grid.width, grid.height, x, y)) {
    return null;
  }
  if ((x === grid.start.x && y === grid.start.y) || (x === grid.goal.x && y === grid.goal.y)) {
    return 1;
  }
  const terrain = grid.cells[toIndex(grid.width, x, y)];
  if (terrain === 'wall') {
    return null;
  }
  return TERRAIN_WEIGHT[terrain];
}

export function setTerrain(
  grid: GridMap,
  x: number,
  y: number,
  terrain: TerrainType,
): GridMap {
  if (!inBounds(grid.width, grid.height, x, y)) {
    return grid;
  }
  if ((x === grid.start.x && y === grid.start.y) || (x === grid.goal.x && y === grid.goal.y)) {
    return grid;
  }
  const idx = toIndex(grid.width, x, y);
  if (grid.cells[idx] === terrain) {
    return grid;
  }
  const nextCells = [...grid.cells];
  nextCells[idx] = terrain;
  return {
    ...grid,
    cells: nextCells,
  };
}

export function moveStart(grid: GridMap, coord: GridCoord): GridMap {
  if (!inBounds(grid.width, grid.height, coord.x, coord.y)) {
    return grid;
  }
  if (coordsEqual(coord, grid.goal) || coordsEqual(coord, grid.start)) {
    return grid;
  }
  const idx = toIndex(grid.width, coord.x, coord.y);
  let nextCells: readonly TerrainType[] = grid.cells;
  if (grid.cells[idx] !== 'empty') {
    const copy = [...grid.cells];
    copy[idx] = 'empty';
    nextCells = copy;
  }
  return {
    ...grid,
    cells: nextCells,
    start: { x: coord.x, y: coord.y },
  };
}

export function moveGoal(grid: GridMap, coord: GridCoord): GridMap {
  if (!inBounds(grid.width, grid.height, coord.x, coord.y)) {
    return grid;
  }
  if (coordsEqual(coord, grid.start) || coordsEqual(coord, grid.goal)) {
    return grid;
  }
  const idx = toIndex(grid.width, coord.x, coord.y);
  let nextCells: readonly TerrainType[] = grid.cells;
  if (grid.cells[idx] !== 'empty') {
    const copy = [...grid.cells];
    copy[idx] = 'empty';
    nextCells = copy;
  }
  return {
    ...grid,
    cells: nextCells,
    goal: { x: coord.x, y: coord.y },
  };
}

export function clearNonWallTerrain(grid: GridMap): GridMap {
  const nextCells = grid.cells.map((cell) => (cell === 'swamp' ? 'empty' : cell));
  return {
    ...grid,
    cells: nextCells,
  };
}

export function diffGridCells(prev: GridMap, next: GridMap): number[] {
  if (prev.width !== next.width || prev.height !== next.height) {
    return [];
  }
  const changed: number[] = [];
  for (let i = 0; i < prev.cells.length; i++) {
    if (prev.cells[i] !== next.cells[i]) {
      changed.push(i);
    }
  }
  return changed;
}

export function computePathCost(grid: GridMap, path: readonly GridCoord[]): number {
  if (path.length <= 1) {
    return 0;
  }
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const stepCost = getStepCost(grid, path[i].x, path[i].y);
    if (stepCost === null) {
      throw new Error(`Invalid path enters impassable cell (${path[i].x}, ${path[i].y})`);
    }
    total += stepCost;
  }
  return total;
}

function clampCoord(width: number, height: number, coord: GridCoord): GridCoord {
  return {
    x: Math.max(0, Math.min(width - 1, Math.floor(coord.x))),
    y: Math.max(0, Math.min(height - 1, Math.floor(coord.y))),
  };
}
