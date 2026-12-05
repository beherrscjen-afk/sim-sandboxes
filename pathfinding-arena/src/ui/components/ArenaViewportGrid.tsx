import React, { useState } from 'react';
import {
  ALGORITHM_IDS,
  ArenaState,
  GridCoord,
  getTerrain,
} from '../../engine';
import { BrushTool, Translations, ViewMode } from '../i18n';
import { ALGORITHM_PALETTE, GridCanvas } from './GridCanvas';

interface ArenaViewportGridProps {
  readonly arenaState: ArenaState;
  readonly viewMode: ViewMode;
  readonly activeBrush: BrushTool;
  readonly t: Translations;
  readonly onPaintCell: (x: number, y: number, terrain: BrushTool) => void;
  readonly onMoveStart: (coord: GridCoord) => void;
  readonly onMoveGoal: (coord: GridCoord) => void;
  readonly onClearSwamp: () => void;
  readonly onClearWalls: () => void;
  readonly onSwitchToRace: () => void;
}

export const ArenaViewportGrid: React.FC<ArenaViewportGridProps> = ({
  arenaState,
  viewMode,
  activeBrush,
  t,
  onPaintCell,
  onMoveStart,
  onMoveGoal,
  onClearSwamp,
  onClearWalls,
  onSwitchToRace,
}) => {
  const [hoverCoord, setHoverCoord] = useState<GridCoord | null>(null);

  if (viewMode === 'editor') {
    const hoverTerrain = hoverCoord
      ? getTerrain(arenaState.grid, hoverCoord.x, hoverCoord.y)
      : null;

    const weightText =
      hoverTerrain === 'wall'
        ? t.editor.weightWall
        : hoverTerrain === 'swamp'
          ? t.editor.weightSwamp
          : hoverTerrain === 'empty'
            ? t.editor.weightEmpty
            : '—';

    return (
      <main className="arena-workspace">
        <section className="editor-card" data-testid="editor-view">
          <div className="editor-header">
            <div className="viewport-title-group">
              <span className="alg-name">{t.editor.title}</span>
              <span className="editor-hint">{t.editor.hint}</span>
            </div>
            <div className="editor-telemetry">
              <span className="mono-chip">
                {t.editor.coord}:{' '}
                {hoverCoord ? `(${hoverCoord.x}, ${hoverCoord.y})` : '—'}
              </span>
              <span className="mono-chip">
                {t.editor.weightLabel}: {weightText}
              </span>
              <button
                type="button"
                data-testid="clear-swamp-btn"
                className="btn btn-outline"
                onClick={onClearSwamp}
              >
                {t.editor.clearSwamp}
              </button>
              <button
                type="button"
                data-testid="clear-walls-btn"
                className="btn btn-outline"
                onClick={onClearWalls}
              >
                {t.editor.clearAllWalls}
              </button>
              <button
                type="button"
                data-testid="editor-back-race-btn"
                className="btn btn-primary"
                onClick={onSwitchToRace}
              >
                {t.editor.backToRace}
              </button>
            </div>
          </div>
          <GridCanvas
            grid={arenaState.grid}
            activeBrush={activeBrush}
            onPaintCell={onPaintCell}
            onMoveStart={onMoveStart}
            onMoveGoal={onMoveGoal}
            onHoverCoord={setHoverCoord}
            testId="editor-canvas"
          />
        </section>
      </main>
    );
  }

  return (
    <main className="arena-workspace">
      <div className="race-grid" data-testid="race-grid">
        {ALGORITHM_IDS.map((alg) => {
          const snap = arenaState.snapshots[alg];
          const algText = t.algorithms[alg];
          const palette = ALGORITHM_PALETTE[alg];

          return (
            <section
              key={alg}
              className="viewport-card"
              data-testid={`viewport-${alg}`}
              data-status={snap.status}
            >
              <div className="viewport-header">
                <div className="viewport-title-group">
                  <span
                    className="alg-dot"
                    style={{
                      backgroundColor: palette.accent,
                      boxShadow: `0 0 8px ${palette.accent}`,
                    }}
                  />
                  <span className="alg-name">{algText.name}</span>
                  <span className="alg-rule-pill">{algText.shortRule}</span>
                </div>

                <div className="viewport-meta">
                  <span className="mini-stat">
                    <span>{t.miniLabels.visited}</span>
                    <span className="mini-stat-val">{snap.metrics.visitedCount}</span>
                  </span>
                  <span className="mini-stat">
                    <span>{t.miniLabels.steps}</span>
                    <span className="mini-stat-val">
                      {snap.status === 'FOUND' ? snap.metrics.pathSteps : '—'}
                    </span>
                  </span>
                  <span className="mini-stat">
                    <span>{t.miniLabels.cost}</span>
                    <span className="mini-stat-val">
                      {snap.status === 'FOUND' ? snap.metrics.totalCost : '—'}
                    </span>
                  </span>

                  {snap.stale && (
                    <span className="stale-badge">{t.staleTag}</span>
                  )}

                  <span
                    className={`status-badge status-${snap.status}`}
                    data-testid={`status-${alg}`}
                  >
                    {t.statuses[snap.status]}
                  </span>
                </div>
              </div>

              <GridCanvas
                grid={arenaState.grid}
                snapshot={snap}
                algorithm={alg}
                activeBrush={activeBrush}
                onPaintCell={onPaintCell}
                onMoveStart={onMoveStart}
                onMoveGoal={onMoveGoal}
                testId={`canvas-${alg}`}
              />
            </section>
          );
        })}
      </div>
    </main>
  );
};
