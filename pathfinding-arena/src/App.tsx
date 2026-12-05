import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ALGORITHM_IDS,
  ArenaState,
  DEFAULT_SEED,
  GridCoord,
  GridMap,
  PathfindingArena,
  PresetMapId,
  clearNonWallTerrain,
  createArena,
  generatePresetMap,
  moveGoal,
  moveStart,
  setTerrain,
} from './engine';
import { ArenaViewportGrid } from './ui/components/ArenaViewportGrid';
import { TelemetryLeaderboard } from './ui/components/TelemetryLeaderboard';
import { TopControlBar } from './ui/components/TopControlBar';
import {
  BrushTool,
  Locale,
  TRANSLATIONS,
  ViewMode,
  detectInitialLocale,
} from './ui/i18n';

export const App: React.FC = () => {
  const [locale, setLocale] = useState<Locale>(() => detectInitialLocale());
  const [preset, setPreset] = useState<PresetMapId>('swamp-trap');
  const [seed, setSeed] = useState<number>(DEFAULT_SEED);
  const [activeBrush, setActiveBrush] = useState<BrushTool>('wall');
  const [viewMode, setViewMode] = useState<ViewMode>('race');
  const [speed, setSpeed] = useState<number>(4);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const arenaRef = useRef<PathfindingArena | null>(null);
  if (arenaRef.current === null) {
    arenaRef.current = createArena(generatePresetMap('swamp-trap', { seed: DEFAULT_SEED }));
  }

  const [arenaState, setArenaState] = useState<ArenaState>(() =>
    arenaRef.current!.getState(),
  );

  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const t = TRANSLATIONS[locale];

  const hasStale = useMemo(
    () => ALGORITHM_IDS.some((alg) => arenaState.snapshots[alg].stale),
    [arenaState],
  );

  useEffect(() => {
    document.title = `${t.appTitle} — ${t.appSubtitle}`;
  }, [t.appTitle, t.appSubtitle]);

  // Deterministic requestAnimationFrame step loop
  useEffect(() => {
    if (!isPlaying) return;

    let rafId = 0;
    let lastTime = performance.now();
    let accMs = 0;

    const stepsPerSecond = speed <= 4 ? speed * 15 : speed * 24;
    const intervalMs = 1000 / stepsPerSecond;

    const tick = (now: number) => {
      const dt = Math.min(80, Math.max(0, now - lastTime));
      lastTime = now;
      accMs += dt;

      let state = arenaRef.current!.getState();
      let stepped = false;
      let budget = 0;

      while (accMs >= intervalMs && !state.allFinished && budget < 12) {
        state = arenaRef.current!.stepAll();
        accMs -= intervalMs;
        stepped = true;
        budget++;
      }

      if (stepped) {
        setArenaState(state);
      }

      if (state.allFinished) {
        setIsPlaying(false);
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, speed]);

  const applyEditedGrid = useCallback(
    (nextGrid: GridMap) => {
      const arena = arenaRef.current!;
      const curr = arena.getState();
      if (nextGrid === curr.grid) return;

      if (isPlayingRef.current) {
        setArenaState(arena.applyGridEdit(nextGrid, { autoReplan: true }));
        return;
      }

      const hasStarted = ALGORITHM_IDS.some(
        (alg) => curr.snapshots[alg].metrics.stepsExecuted > 0 || curr.allFinished,
      );
      if (hasStarted) {
        setArenaState(arena.applyGridEdit(nextGrid, { autoReplan: false }));
      } else {
        setArenaState(arena.resetAll(nextGrid));
      }
    },
    [],
  );

  const handlePaintCell = useCallback(
    (x: number, y: number, terrain: BrushTool) => {
      const currGrid = arenaRef.current!.getState().grid;
      const nextGrid = setTerrain(currGrid, x, y, terrain);
      applyEditedGrid(nextGrid);
    },
    [applyEditedGrid],
  );

  const handleMoveStart = useCallback(
    (coord: GridCoord) => {
      const currGrid = arenaRef.current!.getState().grid;
      const nextGrid = moveStart(currGrid, coord);
      applyEditedGrid(nextGrid);
    },
    [applyEditedGrid],
  );

  const handleMoveGoal = useCallback(
    (coord: GridCoord) => {
      const currGrid = arenaRef.current!.getState().grid;
      const nextGrid = moveGoal(currGrid, coord);
      applyEditedGrid(nextGrid);
    },
    [applyEditedGrid],
  );

  const handleSelectPreset = useCallback(
    (nextPreset: PresetMapId) => {
      setIsPlaying(false);
      setPreset(nextPreset);
      const nextGrid = generatePresetMap(nextPreset, { seed });
      setArenaState(arenaRef.current!.resetAll(nextGrid));
    },
    [seed],
  );

  const handleNewSeed = useCallback(() => {
    setIsPlaying(false);
    const nextSeed = seed + 137;
    setSeed(nextSeed);
    const nextGrid = generatePresetMap(preset, { seed: nextSeed });
    setArenaState(arenaRef.current!.resetAll(nextGrid));
  }, [preset, seed]);

  const handleTogglePlay = useCallback(() => {
    if (isPlayingRef.current) {
      setIsPlaying(false);
      return;
    }

    const arena = arenaRef.current!;
    const curr = arena.getState();
    const currStale = ALGORITHM_IDS.some((alg) => curr.snapshots[alg].stale);

    if (currStale) {
      setArenaState(arena.replanAll());
    } else if (curr.allFinished) {
      setArenaState(arena.resetAll());
    }
    setIsPlaying(true);
  }, []);

  const handleStep = useCallback(() => {
    if (isPlayingRef.current) return;
    const arena = arenaRef.current!;
    const curr = arena.getState();
    const currStale = ALGORITHM_IDS.some((alg) => curr.snapshots[alg].stale);

    if (currStale) {
      arena.replanAll();
    }
    setArenaState(arena.stepAll());
  }, []);

  const handleReplan = useCallback(() => {
    const next = arenaRef.current!.replanAll();
    setArenaState(next);
    setIsPlaying(true);
  }, []);

  const handleReset = useCallback(() => {
    setIsPlaying(false);
    setArenaState(arenaRef.current!.resetAll());
  }, []);

  const handleClearSwamp = useCallback(() => {
    const currGrid = arenaRef.current!.getState().grid;
    const nextGrid = clearNonWallTerrain(currGrid);
    applyEditedGrid(nextGrid);
  }, [applyEditedGrid]);

  const handleClearWalls = useCallback(() => {
    const currGrid = arenaRef.current!.getState().grid;
    const nextCells = currGrid.cells.map((c) => (c === 'wall' ? 'empty' : c));
    applyEditedGrid({ ...currGrid, cells: nextCells });
  }, [applyEditedGrid]);

  const handleToggleLocale = useCallback(() => {
    setLocale((prev) => (prev === 'zh' ? 'en' : 'zh'));
  }, []);

  const handleChangeView = useCallback((mode: ViewMode) => {
    if (mode === 'editor') {
      setIsPlaying(false);
    }
    setViewMode(mode);
  }, []);

  return (
    <div className="arena-shell">
      <TopControlBar
        t={t}
        locale={locale}
        preset={preset}
        activeBrush={activeBrush}
        viewMode={viewMode}
        isPlaying={isPlaying}
        allFinished={arenaState.allFinished}
        hasStale={hasStale}
        speed={speed}
        onSelectPreset={handleSelectPreset}
        onNewSeed={handleNewSeed}
        onSelectBrush={setActiveBrush}
        onTogglePlay={handleTogglePlay}
        onStep={handleStep}
        onReplan={handleReplan}
        onReset={handleReset}
        onChangeSpeed={setSpeed}
        onChangeView={handleChangeView}
        onToggleLocale={handleToggleLocale}
      />

      <ArenaViewportGrid
        arenaState={arenaState}
        viewMode={viewMode}
        activeBrush={activeBrush}
        t={t}
        onPaintCell={handlePaintCell}
        onMoveStart={handleMoveStart}
        onMoveGoal={handleMoveGoal}
        onClearSwamp={handleClearSwamp}
        onClearWalls={handleClearWalls}
        onSwitchToRace={() => handleChangeView('race')}
      />

      <TelemetryLeaderboard
        arenaState={arenaState}
        hasStale={hasStale}
        t={t}
      />
    </div>
  );
};
