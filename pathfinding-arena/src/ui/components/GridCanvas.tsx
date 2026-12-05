import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlgorithmId, GridCoord, GridMap, SolverSnapshot, toIndex } from '../../engine';
import { BrushTool } from '../i18n';

export const ALGORITHM_PALETTE: Readonly<
  Record<
    AlgorithmId,
    {
      readonly accent: string;
      readonly visitedBase: readonly [number, number, number];
      readonly visitedPulse: readonly [number, number, number];
      readonly frontier: string;
    }
  >
> = {
  astar: {
    accent: '#22d3ee',
    visitedBase: [14, 116, 144],
    visitedPulse: [34, 211, 238],
    frontier: '#67e8f9',
  },
  dijkstra: {
    accent: '#34d399',
    visitedBase: [6, 95, 70],
    visitedPulse: [52, 211, 153],
    frontier: '#6ee7b7',
  },
  bfs: {
    accent: '#a78bfa',
    visitedBase: [91, 33, 182],
    visitedPulse: [167, 139, 250],
    frontier: '#c4b5fd',
  },
  greedy: {
    accent: '#fb7185',
    visitedBase: [159, 18, 57],
    visitedPulse: [251, 113, 133],
    frontier: '#fda4af',
  },
};

interface GridCanvasProps {
  readonly grid: GridMap;
  readonly snapshot?: SolverSnapshot;
  readonly algorithm?: AlgorithmId;
  readonly activeBrush: BrushTool;
  readonly onPaintCell: (x: number, y: number, terrain: BrushTool) => void;
  readonly onMoveStart: (coord: GridCoord) => void;
  readonly onMoveGoal: (coord: GridCoord) => void;
  readonly onHoverCoord?: (coord: GridCoord | null) => void;
  readonly testId?: string;
}

type DragAction = 'none' | 'paint' | 'move-start' | 'move-goal';

export const GridCanvas: React.FC<GridCanvasProps> = ({
  grid,
  snapshot,
  algorithm = 'astar',
  activeBrush,
  onPaintCell,
  onMoveStart,
  onMoveGoal,
  onHoverCoord,
  testId,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({
    w: 580,
    h: 270,
  });
  const [hoverCell, setHoverCell] = useState<GridCoord | null>(null);

  const dragRef = useRef<{
    mode: DragAction;
    lastCoord: GridCoord | null;
    brush: BrushTool;
  }>({ mode: 'none', lastCoord: null, brush: activeBrush });

  const callbacksRef = useRef({
    onPaintCell,
    onMoveStart,
    onMoveGoal,
    onHoverCoord,
  });
  callbacksRef.current = {
    onPaintCell,
    onMoveStart,
    onMoveGoal,
    onHoverCoord,
  };

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      const nextW = Math.max(120, Math.floor(rect.width - 12));
      const nextH = Math.max(80, Math.floor(rect.height - 8));
      setStageSize((prev) =>
        prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH },
      );
    };

    update();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(update);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  const cellSize = Math.max(
    8,
    Math.floor(Math.min(stageSize.w / grid.width, stageSize.h / grid.height)),
  );
  const canvasWidth = cellSize * grid.width;
  const canvasHeight = cellSize * grid.height;

  const gridMetaRef = useRef({
    width: grid.width,
    height: grid.height,
    cellSize,
    canvasWidth,
    canvasHeight,
  });
  gridMetaRef.current = {
    width: grid.width,
    height: grid.height,
    cellSize,
    canvasWidth,
    canvasHeight,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const targetW = Math.round(canvasWidth * dpr);
    const targetH = Math.round(canvasHeight * dpr);

    if (canvas.width !== targetW) {
      canvas.width = targetW;
    }
    if (canvas.height !== targetH) {
      canvas.height = targetH;
    }
    canvas.style.width = `${canvasWidth}px`;
    canvas.style.height = `${canvasHeight}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    drawGridFrame(ctx, grid, cellSize, algorithm, snapshot, hoverCell);
    ctx.restore();
  }, [grid, cellSize, canvasWidth, canvasHeight, algorithm, snapshot, hoverCell]);

  const coordFromClient = useCallback(
    (clientX: number, clientY: number, clampToBounds: boolean): GridCoord | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;

      const meta = gridMetaRef.current;
      const relX = ((clientX - rect.left) / rect.width) * meta.canvasWidth;
      const relY = ((clientY - rect.top) / rect.height) * meta.canvasHeight;
      let gx = Math.floor(relX / meta.cellSize);
      let gy = Math.floor(relY / meta.cellSize);

      if (clampToBounds) {
        gx = Math.max(0, Math.min(meta.width - 1, gx));
        gy = Math.max(0, Math.min(meta.height - 1, gy));
        return { x: gx, y: gy };
      }

      if (gx < 0 || gx >= meta.width || gy < 0 || gy >= meta.height) {
        return null;
      }
      return { x: gx, y: gy };
    },
    [],
  );

  const paintLine = useCallback(
    (from: GridCoord | null, to: GridCoord, brush: BrushTool) => {
      if (!from) {
        callbacksRef.current.onPaintCell(to.x, to.y, brush);
        return;
      }
      let x0 = from.x;
      let y0 = from.y;
      const x1 = to.x;
      const y1 = to.y;
      const dx = Math.abs(x1 - x0);
      const dy = Math.abs(y1 - y0);
      const sx = x0 < x1 ? 1 : -1;
      const sy = y0 < y1 ? 1 : -1;
      let err = dx - dy;

      while (true) {
        callbacksRef.current.onPaintCell(x0, y0, brush);
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * err;
        if (e2 > -dy) {
          err -= dy;
          x0 += sx;
        }
        if (e2 < dx) {
          err += dx;
          y0 += sy;
        }
      }
    },
    [],
  );

  useEffect(() => {
    const handleWindowPointerMove = (e: PointerEvent) => {
      if (dragRef.current.mode === 'none') return;
      const coord = coordFromClient(e.clientX, e.clientY, true);
      if (!coord) return;

      setHoverCell(coord);
      callbacksRef.current.onHoverCoord?.(coord);

      const last = dragRef.current.lastCoord;
      if (last && last.x === coord.x && last.y === coord.y) return;

      if (dragRef.current.mode === 'move-start') {
        callbacksRef.current.onMoveStart(coord);
        dragRef.current.lastCoord = coord;
      } else if (dragRef.current.mode === 'move-goal') {
        callbacksRef.current.onMoveGoal(coord);
        dragRef.current.lastCoord = coord;
      } else if (dragRef.current.mode === 'paint') {
        paintLine(last, coord, dragRef.current.brush);
        dragRef.current.lastCoord = coord;
      }
    };

    const handleWindowPointerUp = () => {
      dragRef.current.mode = 'none';
      dragRef.current.lastCoord = null;
    };

    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', handleWindowPointerUp);
    window.addEventListener('pointercancel', handleWindowPointerUp);
    return () => {
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerUp);
      window.removeEventListener('pointercancel', handleWindowPointerUp);
    };
  }, [coordFromClient, paintLine]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    if (typeof window !== 'undefined') {
      window.getSelection()?.removeAllRanges();
    }

    const coord = coordFromClient(e.clientX, e.clientY, false);
    if (!coord) return;

    if (coord.x === grid.start.x && coord.y === grid.start.y) {
      dragRef.current = {
        mode: 'move-start',
        lastCoord: coord,
        brush: activeBrush,
      };
      return;
    }
    if (coord.x === grid.goal.x && coord.y === grid.goal.y) {
      dragRef.current = {
        mode: 'move-goal',
        lastCoord: coord,
        brush: activeBrush,
      };
      return;
    }

    dragRef.current = {
      mode: 'paint',
      lastCoord: coord,
      brush: activeBrush,
    };
    onPaintCell(coord.x, coord.y, activeBrush);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current.mode !== 'none') return;
    const coord = coordFromClient(e.clientX, e.clientY, false);
    setHoverCell(coord);
    onHoverCoord?.(coord);
  };

  const handlePointerLeave = () => {
    if (dragRef.current.mode !== 'none') return;
    setHoverCell(null);
    onHoverCoord?.(null);
  };

  const isHoverEndpoint =
    hoverCell !== null &&
    ((hoverCell.x === grid.start.x && hoverCell.y === grid.start.y) ||
      (hoverCell.x === grid.goal.x && hoverCell.y === grid.goal.y));

  return (
    <div ref={stageRef} className="canvas-stage">
      <canvas
        ref={canvasRef}
        data-testid={testId}
        className="grid-canvas"
        style={{ cursor: isHoverEndpoint ? 'grab' : 'crosshair' }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onDragStart={(e) => e.preventDefault()}
      />
    </div>
  );
};

function drawGridFrame(
  ctx: CanvasRenderingContext2D,
  grid: GridMap,
  cellSize: number,
  algorithm: AlgorithmId,
  snapshot: SolverSnapshot | undefined,
  hoverCell: GridCoord | null,
): void {
  const w = grid.width;
  const h = grid.height;
  const palette = ALGORITHM_PALETTE[algorithm];
  const stepsExecuted = snapshot?.metrics.stepsExecuted ?? 0;

  // Base empty field background
  ctx.fillStyle = '#090f19';
  ctx.fillRect(0, 0, w * cellSize, h * cellSize);

  // Render terrain + solver exploration ripples
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = toIndex(w, x, y);
      const terrain = grid.cells[idx];
      const px = x * cellSize;
      const py = y * cellSize;

      if (terrain === 'wall') {
        ctx.fillStyle = '#1f2b3d';
        ctx.fillRect(px, py, cellSize, cellSize);
        if (cellSize >= 12) {
          ctx.fillStyle = '#334155';
          ctx.fillRect(px + 1, py + 1, cellSize - 2, 2);
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(px + 1, py + cellSize - 2, cellSize - 2, 1.5);
        }
        continue;
      }

      if (terrain === 'swamp') {
        ctx.fillStyle = '#36270c';
        ctx.fillRect(px, py, cellSize, cellSize);
        if (cellSize >= 12) {
          ctx.fillStyle = 'rgba(217, 119, 6, 0.28)';
          ctx.fillRect(px + 2, py + 2, cellSize - 4, cellSize - 4);
          ctx.fillStyle = 'rgba(251, 191, 36, 0.55)';
          const r = Math.max(1.2, cellSize * 0.1);
          ctx.beginPath();
          ctx.arc(px + cellSize * 0.5, py + cellSize * 0.5, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Overlay visited ripple & open frontier if snapshot is present
      if (snapshot) {
        const visitStep = snapshot.visitStepByIndex[idx];
        const isOpen = snapshot.openMaskByIndex[idx] === 1;

        if (visitStep > 0) {
          const age = Math.max(0, stepsExecuted - visitStep);
          const freshness = Math.max(0, 1 - age / 18);
          const r = Math.round(
            palette.visitedBase[0] +
              (palette.visitedPulse[0] - palette.visitedBase[0]) * freshness,
          );
          const g = Math.round(
            palette.visitedBase[1] +
              (palette.visitedPulse[1] - palette.visitedBase[1]) * freshness,
          );
          const b = Math.round(
            palette.visitedBase[2] +
              (palette.visitedPulse[2] - palette.visitedBase[2]) * freshness,
          );
          const alpha = terrain === 'swamp' ? 0.34 + freshness * 0.32 : 0.36 + freshness * 0.42;
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(2)})`;
          ctx.fillRect(px + 1, py + 1, cellSize - 2, cellSize - 2);
        } else if (isOpen) {
          ctx.fillStyle =
            terrain === 'swamp' ? 'rgba(251, 191, 36, 0.22)' : 'rgba(15, 23, 42, 0.5)';
          ctx.fillRect(px + 1, py + 1, cellSize - 2, cellSize - 2);
          ctx.strokeStyle = palette.frontier;
          ctx.lineWidth = Math.max(1, cellSize * 0.09);
          ctx.strokeRect(
            px + 1.5,
            py + 1.5,
            Math.max(2, cellSize - 3),
            Math.max(2, cellSize - 3),
          );
        }
      }
    }
  }

  // Crisp subtle tactical grid lines
  ctx.strokeStyle = 'rgba(30, 41, 59, 0.6)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= w; x++) {
    const lx = x * cellSize + 0.5;
    ctx.moveTo(lx, 0);
    ctx.lineTo(lx, h * cellSize);
  }
  for (let y = 0; y <= h; y++) {
    const ly = y * cellSize + 0.5;
    ctx.moveTo(0, ly);
    ctx.lineTo(w * cellSize, ly);
  }
  ctx.stroke();

  // Golden trajectory path
  if (snapshot && snapshot.path.length > 1) {
    const isStale = snapshot.stale;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (isStale) {
      ctx.setLineDash([Math.max(3, cellSize * 0.25), Math.max(3, cellSize * 0.25)]);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
      ctx.lineWidth = Math.max(2, cellSize * 0.22);
    } else {
      // Soft outer gold halo
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.32)';
      ctx.lineWidth = Math.max(4, cellSize * 0.44);
      tracePath(ctx, snapshot.path, cellSize);
      ctx.stroke();

      // Core trajectory beam
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = Math.max(2, cellSize * 0.22);
    }

    tracePath(ctx, snapshot.path, cellSize);
    ctx.stroke();
    ctx.restore();
  }

  // Start marker (teal beacon)
  drawEndpoint(
    ctx,
    grid.start,
    cellSize,
    '#14b8a6',
    '#5eead4',
    'S',
    'circle',
  );

  // Goal marker (amber reticle diamond)
  drawEndpoint(
    ctx,
    grid.goal,
    cellSize,
    '#d97706',
    '#fcd34d',
    'G',
    'diamond',
  );

  // Hover reticle
  if (hoverCell) {
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(
      hoverCell.x * cellSize + 1,
      hoverCell.y * cellSize + 1,
      cellSize - 2,
      cellSize - 2,
    );
  }
}

function tracePath(
  ctx: CanvasRenderingContext2D,
  path: readonly GridCoord[],
  cellSize: number,
): void {
  ctx.beginPath();
  for (let i = 0; i < path.length; i++) {
    const cx = path[i].x * cellSize + cellSize * 0.5;
    const cy = path[i].y * cellSize + cellSize * 0.5;
    if (i === 0) {
      ctx.moveTo(cx, cy);
    } else {
      ctx.lineTo(cx, cy);
    }
  }
}

function drawEndpoint(
  ctx: CanvasRenderingContext2D,
  coord: GridCoord,
  cellSize: number,
  fill: string,
  stroke: string,
  label: string,
  shape: 'circle' | 'diamond',
): void {
  const cx = coord.x * cellSize + cellSize * 0.5;
  const cy = coord.y * cellSize + cellSize * 0.5;
  const radius = Math.max(4, cellSize * 0.36);

  ctx.save();
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.6;

  ctx.beginPath();
  if (shape === 'circle') {
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  } else {
    ctx.moveTo(cx, cy - radius * 1.08);
    ctx.lineTo(cx + radius * 1.08, cy);
    ctx.lineTo(cx, cy + radius * 1.08);
    ctx.lineTo(cx - radius * 1.08, cy);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();

  if (cellSize >= 14) {
    ctx.fillStyle = '#041019';
    ctx.font = `700 ${Math.max(8, Math.floor(cellSize * 0.48))}px Inter, Segoe UI, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy + 0.5);
  }
  ctx.restore();
}
