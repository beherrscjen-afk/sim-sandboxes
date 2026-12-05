import {
  CARDINAL_DIRS,
  createGrid,
  inBounds,
  toIndex,
} from './grid';
import { createRng, randInt, shuffleInPlace } from './prng';
import {
  GridCoord,
  GridMap,
  PresetMapId,
  PresetOptions,
  TerrainType,
} from './types';

export const DEFAULT_GRID_WIDTH = 37;
export const DEFAULT_GRID_HEIGHT = 17;
export const DEFAULT_SEED = 2026;

export function generatePresetMap(
  presetId: PresetMapId,
  options?: PresetOptions,
): GridMap {
  const width = Math.max(11, Math.floor(options?.width ?? DEFAULT_GRID_WIDTH));
  const height = Math.max(9, Math.floor(options?.height ?? DEFAULT_GRID_HEIGHT));
  const seed = Math.floor(options?.seed ?? DEFAULT_SEED);

  switch (presetId) {
    case 'classic-maze':
      return generateClassicMaze(width, height, seed);
    case 'swamp-trap':
      return generateSwampTrap(width, height, seed);
    case 'dual-bottleneck':
      return generateDualBottleneck(width, height, seed);
    case 'random-battlefield':
      return generateRandomBattlefield(width, height, seed);
  }
}

function generateClassicMaze(width: number, height: number, seed: number): GridMap {
  const rng = createRng(seed);
  const start: GridCoord = { x: 1, y: 1 };
  const goalX = width % 2 === 1 ? width - 2 : width - 3;
  const goalY = height % 2 === 1 ? height - 2 : height - 3;
  const goal: GridCoord = { x: goalX, y: goalY };

  const cells = new Array<TerrainType>(width * height).fill('wall');
  const carve = (x: number, y: number) => {
    cells[toIndex(width, x, y)] = 'empty';
  };

  const stack: GridCoord[] = [start];
  carve(start.x, start.y);

  const stepDirs: readonly GridCoord[] = [
    { x: 0, y: -2 },
    { x: 2, y: 0 },
    { x: 0, y: 2 },
    { x: -2, y: 0 },
  ];

  while (stack.length > 0) {
    const curr = stack[stack.length - 1];
    const dirs = shuffleInPlace(rng, [...stepDirs]);
    let carved = false;

    for (let i = 0; i < dirs.length; i++) {
      const nx = curr.x + dirs[i].x;
      const ny = curr.y + dirs[i].y;
      if (nx <= 0 || nx >= width - 1 || ny <= 0 || ny >= height - 1) {
        continue;
      }
      if (cells[toIndex(width, nx, ny)] === 'wall') {
        const midX = curr.x + dirs[i].x / 2;
        const midY = curr.y + dirs[i].y / 2;
        carve(midX, midY);
        carve(nx, ny);
        stack.push({ x: nx, y: ny });
        carved = true;
        break;
      }
    }

    if (!carved) {
      stack.pop();
    }
  }

  // Ensure goal cell is connected if dimensions had an even edge
  carve(goal.x, goal.y);
  if (cells[toIndex(width, goal.x - 1, goal.y)] === 'wall' && cells[toIndex(width, goal.x, goal.y - 1)] === 'wall') {
    carve(goal.x - 1, goal.y);
  }

  return { width, height, cells, start, goal };
}

function generateSwampTrap(width: number, height: number, seed: number): GridMap {
  const rng = createRng(seed);
  const cy = Math.floor(height / 2);
  const start: GridCoord = { x: 2, y: cy };
  const goal: GridCoord = { x: width - 3, y: cy };

  const base = createGrid(width, height, 'empty', start, goal);
  const cells = [...base.cells];
  const paint = (x: number, y: number, t: TerrainType) => {
    if (!inBounds(width, height, x, y)) return;
    if ((x === start.x && y === start.y) || (x === goal.x && y === goal.y)) return;
    cells[toIndex(width, x, y)] = t;
  };

  // Central swamp bridge bounded by walls above and below so BFS/Greedy take straight route
  const bridgeLeft = Math.max(5, Math.floor(width * 0.16));
  const bridgeRight = Math.min(width - 6, Math.floor(width * 0.84));
  const upperWallY = Math.max(3, cy - 2);
  const lowerWallY = Math.min(height - 4, cy + 2);

  for (let x = bridgeLeft; x <= bridgeRight; x++) {
    paint(x, upperWallY, 'wall');
    paint(x, lowerWallY, 'wall');
  }

  // Dense swamp across central corridor (step cost 5 per tile)
  const swampLeft = bridgeLeft + 1;
  const swampRight = bridgeRight - 1;
  for (let x = swampLeft; x <= swampRight; x++) {
    for (let y = upperWallY + 1; y <= lowerWallY - 1; y++) {
      paint(x, y, 'swamp');
    }
  }

  // Choose primary pristine dry flank (upper or lower) based on seed, add seeded features on opposite flank
  const primaryUpper = rng() < 0.5;
  const safeLaneY = primaryUpper ? 1 : height - 2;
  const altLaneMidY = primaryUpper ? height - 2 : 1;

  // Sprinkle non-blocking tactical pillars and extra swamp pockets in the secondary flank & corners
  const pillarCount = Math.max(4, Math.floor(width / 5));
  for (let i = 0; i < pillarCount; i++) {
    const px = randInt(rng, bridgeLeft, bridgeRight + 1);
    const py = primaryUpper
      ? randInt(rng, lowerWallY + 1, height - 1)
      : randInt(rng, 1, upperWallY);
    if (py !== safeLaneY) {
      paint(px, py, i % 2 === 0 ? 'wall' : 'swamp');
    }
  }

  // Guarantee the chosen dry flanking detour corridor is completely clear of walls & swamps
  const entryX = bridgeLeft - 1;
  const exitX = bridgeRight + 1;
  const yMin = Math.min(cy, safeLaneY);
  const yMax = Math.max(cy, safeLaneY);
  for (let y = yMin; y <= yMax; y++) {
    paint(entryX, y, 'empty');
    paint(exitX, y, 'empty');
  }
  for (let x = entryX; x <= exitX; x++) {
    paint(x, safeLaneY, 'empty');
  }

  // Place a small seeded swamp patch in the alternate lane so seeds look visibly varied
  const patchCenterX = randInt(rng, Math.floor(width * 0.35), Math.floor(width * 0.65));
  for (let dx = -1; dx <= 1; dx++) {
    paint(patchCenterX + dx, altLaneMidY, 'swamp');
  }

  return { width, height, cells, start, goal };
}

function generateDualBottleneck(width: number, height: number, seed: number): GridMap {
  const rng = createRng(seed);
  const cy = Math.floor(height / 2);
  const start: GridCoord = { x: 2, y: cy };
  const goal: GridCoord = { x: width - 3, y: cy };

  const cells = new Array<TerrainType>(width * height).fill('empty');
  const paint = (x: number, y: number, t: TerrainType) => {
    if (!inBounds(width, height, x, y)) return;
    if ((x === start.x && y === start.y) || (x === goal.x && y === goal.y)) return;
    cells[toIndex(width, x, y)] = t;
  };

  // Perimeter border walls
  for (let x = 0; x < width; x++) {
    paint(x, 0, 'wall');
    paint(x, height - 1, 'wall');
  }
  for (let y = 0; y < height; y++) {
    paint(0, y, 'wall');
    paint(width - 1, y, 'wall');
  }

  // Two vertical barrier lines creating 3 chambers
  const barrier1X = Math.floor(width * 0.34);
  const barrier2X = Math.floor(width * 0.66);

  const upperGate1Y = randInt(rng, 2, Math.max(3, cy - 2));
  const lowerGate1Y = randInt(rng, Math.min(height - 4, cy + 3), height - 2);
  const upperGate2Y = randInt(rng, 2, Math.max(3, cy - 2));
  const lowerGate2Y = randInt(rng, Math.min(height - 4, cy + 3), height - 2);

  for (let y = 1; y < height - 1; y++) {
    if (y !== upperGate1Y && y !== lowerGate1Y) {
      paint(barrier1X, y, 'wall');
    }
    if (y !== upperGate2Y && y !== lowerGate2Y) {
      paint(barrier2X, y, 'wall');
    }
  }

  // Lower bottleneck carries heavy swamp mud (weight 5) while upper gate is open dry pass
  for (let dx = -1; dx <= 1; dx++) {
    paint(barrier1X + dx, lowerGate1Y, 'swamp');
    paint(barrier2X + dx, lowerGate2Y, 'swamp');
  }

  // Central concave trap facing start inside middle chamber to punish greedy straight-line bias
  const trapX = Math.floor((barrier1X + barrier2X) / 2) + 1;
  for (let y = Math.max(2, cy - 2); y <= Math.min(height - 3, cy + 2); y++) {
    paint(trapX, y, 'wall');
  }
  paint(trapX - 1, Math.max(2, cy - 2), 'wall');
  paint(trapX - 1, Math.min(height - 3, cy + 2), 'wall');

  // Seeded interior chamber micro-obstacles (keeping upper & lower gates clean)
  const leftMidX = Math.floor((start.x + barrier1X) / 2);
  const rightMidX = Math.floor((barrier2X + goal.x) / 2);
  const leftOffset = randInt(rng, -2, 3);
  const rightOffset = randInt(rng, -2, 3);
  for (let dy = -1; dy <= 1; dy++) {
    const ly = cy + leftOffset + dy;
    const ry = cy + rightOffset + dy;
    if (ly > 1 && ly < height - 2) {
      paint(leftMidX, ly, 'wall');
    }
    if (ry > 1 && ry < height - 2) {
      paint(rightMidX, ry, 'wall');
    }
  }

  // Ensure upper gates and their immediate approach cells remain open
  for (const [bx, gy] of [
    [barrier1X, upperGate1Y],
    [barrier2X, upperGate2Y],
  ]) {
    paint(bx - 1, gy, 'empty');
    paint(bx, gy, 'empty');
    paint(bx + 1, gy, 'empty');
  }

  return { width, height, cells, start, goal };
}

function generateRandomBattlefield(
  width: number,
  height: number,
  seed: number,
): GridMap {
  const cy = Math.floor(height / 2);
  const start: GridCoord = { x: 2, y: cy };
  const goal: GridCoord = { x: width - 3, y: cy };

  for (let attempt = 0; attempt < 32; attempt++) {
    const rng = createRng(seed + attempt * 7919);
    const cells = new Array<TerrainType>(width * height).fill('empty');

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        // Safe 3x3 zone around start and goal
        const nearStart = Math.abs(x - start.x) <= 1 && Math.abs(y - start.y) <= 1;
        const nearGoal = Math.abs(x - goal.x) <= 1 && Math.abs(y - goal.y) <= 1;
        if (nearStart || nearGoal) {
          continue;
        }
        const roll = rng();
        if (roll < 0.22) {
          cells[toIndex(width, x, y)] = 'wall';
        } else if (roll < 0.40) {
          cells[toIndex(width, x, y)] = 'swamp';
        }
      }
    }

    const candidate: GridMap = { width, height, cells, start, goal };
    if (isReachable(candidate)) {
      return candidate;
    }
  }

  // Deterministic fallback corridor if 32 attempts were somehow disconnected
  const fallback = createGrid(width, height, 'empty', start, goal);
  const rng = createRng(seed);
  const cells = [...fallback.cells];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (y === cy) continue;
      const roll = rng();
      if (roll < 0.20) {
        cells[toIndex(width, x, y)] = 'wall';
      } else if (roll < 0.38) {
        cells[toIndex(width, x, y)] = 'swamp';
      }
    }
  }
  return { width, height, cells, start, goal };
}

function isReachable(grid: GridMap): boolean {
  const total = grid.width * grid.height;
  const visited = new Uint8Array(total);
  const startIdx = toIndex(grid.width, grid.start.x, grid.start.y);
  const goalIdx = toIndex(grid.width, grid.goal.x, grid.goal.y);

  const queue: number[] = [startIdx];
  let head = 0;
  visited[startIdx] = 1;

  while (head < queue.length) {
    const idx = queue[head++];
    if (idx === goalIdx) {
      return true;
    }
    const y = Math.floor(idx / grid.width);
    const x = idx - y * grid.width;

    for (let d = 0; d < CARDINAL_DIRS.length; d++) {
      const nx = x + CARDINAL_DIRS[d].x;
      const ny = y + CARDINAL_DIRS[d].y;
      if (!inBounds(grid.width, grid.height, nx, ny)) {
        continue;
      }
      const nIdx = toIndex(grid.width, nx, ny);
      if (visited[nIdx] === 1 || grid.cells[nIdx] === 'wall') {
        continue;
      }
      visited[nIdx] = 1;
      queue.push(nIdx);
    }
  }
  return false;
}
