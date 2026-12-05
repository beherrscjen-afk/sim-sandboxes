import { describe, expect, it } from 'vitest';
import {
  computePathCost,
  createGrid,
  getStepCost,
  getTerrain,
  manhattanDistance,
  moveGoal,
  moveStart,
  setTerrain,
} from '../src/engine/grid.ts';

describe('Grid & Terrain model', () => {
  it('assigns exact integer weights: empty=1, swamp=5, wall=null, start/goal=1', () => {
    let grid = createGrid(7, 5, 'empty', { x: 1, y: 2 }, { x: 5, y: 2 });
    grid = setTerrain(grid, 2, 2, 'swamp');
    grid = setTerrain(grid, 3, 2, 'wall');

    expect(getTerrain(grid, 0, 0)).toBe('empty');
    expect(getStepCost(grid, 0, 0)).toBe(1);
    expect(getStepCost(grid, 2, 2)).toBe(5);
    expect(getStepCost(grid, 3, 2)).toBeNull();
    expect(getStepCost(grid, 1, 2)).toBe(1);
    expect(getStepCost(grid, 5, 2)).toBe(1);
    expect(getStepCost(grid, -1, 0)).toBeNull();
    expect(getStepCost(grid, 7, 0)).toBeNull();
  });

  it('prevents overwriting start or goal with walls or swamps', () => {
    let grid = createGrid(7, 5, 'empty', { x: 1, y: 2 }, { x: 5, y: 2 });
    grid = setTerrain(grid, 1, 2, 'wall');
    grid = setTerrain(grid, 5, 2, 'swamp');

    expect(getTerrain(grid, 1, 2)).toBe('empty');
    expect(getTerrain(grid, 5, 2)).toBe('empty');
    expect(getStepCost(grid, 1, 2)).toBe(1);
    expect(getStepCost(grid, 5, 2)).toBe(1);
  });

  it('moves start and goal cleanly and clears walls/swamp under destination', () => {
    let grid = createGrid(7, 5, 'empty', { x: 1, y: 2 }, { x: 5, y: 2 });
    grid = setTerrain(grid, 2, 1, 'wall');
    grid = setTerrain(grid, 4, 3, 'swamp');

    grid = moveStart(grid, { x: 2, y: 1 });
    grid = moveGoal(grid, { x: 4, y: 3 });

    expect(grid.start).toEqual({ x: 2, y: 1 });
    expect(grid.goal).toEqual({ x: 4, y: 3 });
    expect(getTerrain(grid, 2, 1)).toBe('empty');
    expect(getTerrain(grid, 4, 3)).toBe('empty');

    // Refuses colliding start and goal
    const unchanged = moveStart(grid, { x: 4, y: 3 });
    expect(unchanged.start).toEqual({ x: 2, y: 1 });
  });

  it('computes exact integer Manhattan distance and path traversal cost', () => {
    let grid = createGrid(6, 4, 'empty', { x: 0, y: 0 }, { x: 3, y: 0 });
    grid = setTerrain(grid, 1, 0, 'swamp');
    grid = setTerrain(grid, 2, 0, 'empty');

    expect(manhattanDistance({ x: 0, y: 0 }, { x: 3, y: 2 })).toBe(5);
    const path = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 3, y: 0 },
    ];
    const total = computePathCost(grid, path);
    expect(total).toBe(5 + 1 + 1);
    expect(Number.isInteger(total)).toBe(true);
  });
});
