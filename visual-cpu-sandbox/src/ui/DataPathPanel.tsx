import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Cpu,
  Gamepad2,
  HelpCircle,
  Paintbrush,
  Sparkles,
  Terminal,
} from 'lucide-react';
import {
  GAMEPAD_PORT_ADDR,
  GamepadCode,
  REGISTER_NAMES,
  VRAM_START,
  bytesToGrid,
  gridToBytes,
} from '../engine/index.ts';
import { UI_TEXT, localizeRuntimeError, useI18n } from './i18n.ts';
import { getCpuStore, useCpuStore } from './useCpuStore.ts';

type LedTheme = 'emerald' | 'cyan' | 'amber' | 'pink';
type LedPanelMode = 'MONITOR' | 'STUDIO';

const LED_THEMES: readonly LedTheme[] = ['emerald', 'cyan', 'amber', 'pink'];

function toHex16(val: number): string {
  const u16 = ((val % 65536) + 65536) % 65536;
  return `0x${u16.toString(16).toUpperCase().padStart(4, '0')}`;
}

function emptyGrid(): boolean[][] {
  return Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => false));
}

function initialStudioFrames(): boolean[][][] {
  // Pre-seed Frame 1 with a crisp smiling face & Frame 2 pulsing cross so users can draw or test immediately
  return [
    bytesToGrid([0x3c, 0x42, 0xa5, 0x81, 0xa5, 0x99, 0x42, 0x3c]),
    bytesToGrid([0x00, 0x3c, 0x42, 0x99, 0x81, 0xa5, 0x42, 0x3c]),
  ];
}

export function DataPathPanel() {
  const store = getCpuStore();
  const cpu = useCpuStore((s) => s.cpu);
  const running = useCpuStore((s) => s.running);
  const activeChallenge = useCpuStore((s) => s.activeChallenge);
  const challengeFeedback = useCpuStore((s) => s.challengeFeedback);
  const activeGamepadCode = useCpuStore((s) => s.activeGamepadCode);

  const { lang } = useI18n();
  const t = UI_TEXT[lang].datapath;
  const q = UI_TEXT[lang].quiz;

  const [quizInput, setQuizInput] = useState('');
  const [ledMode, setLedMode] = useState<LedPanelMode>('MONITOR');
  const [ledTheme, setLedTheme] = useState<LedTheme>('emerald');

  // Pixel Studio state (1..4 frames of 8x8 boolean grids)
  const [studioFrames, setStudioFrames] = useState<boolean[][][]>(initialStudioFrames);
  const [activeFrameIdx, setActiveFrameIdx] = useState(0);
  const dragPaintValueRef = useRef<boolean | null>(null);

  useEffect(() => {
    setQuizInput('');
  }, [activeChallenge?.checkpointId]);

  // Global keyboard listener for WASD / Arrow Keys / Space when not typing in editor/inputs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase();
      if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (ledMode !== 'MONITOR') return;

      let code: GamepadCode | null = null;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') code = 1;
      else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') code = 2;
      else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') code = 3;
      else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') code = 4;
      else if (e.key === ' ' || e.key === 'Enter') code = 5;

      if (code !== null) {
        e.preventDefault();
        store.pressGamepad(code);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ledMode, store]);

  // Release pixel-paint drag state on pointerup anywhere
  useEffect(() => {
    const endDrag = () => {
      dragPaintValueRef.current = null;
    };
    window.addEventListener('pointerup', endDrag);
    return () => window.removeEventListener('pointerup', endDrag);
  }, []);

  const changedSet = new Set(cpu.changedRegisters);
  const alu = cpu.aluTrace;
  const gamepadVal = cpu.ram[GAMEPAD_PORT_ADDR] ?? 0;

  const statusText = running
    ? lang === 'zh'
      ? '全速运行中'
      : 'RUNNING'
    : cpu.halted
      ? t.haltReasons[cpu.haltReason] || t.statusLabel.HALTED
      : t.statusLabel[cpu.pauseReason];

  const statusClass =
    cpu.pauseReason === 'BREAKPOINT' ||
    cpu.haltReason === 'MAX_STEPS_EXCEEDED' ||
    cpu.haltReason === 'RUNTIME_ERROR'
      ? 'pill pill-crimson'
      : cpu.pauseReason === 'CHALLENGE'
        ? 'pill pill-amber'
        : running || cpu.phase === 'EXECUTE'
          ? 'pill pill-emerald'
          : 'pill pill-cyan';

  const submitManualQuiz = () => {
    const parsed = Number.parseInt(quizInput.trim(), 10);
    if (Number.isSafeInteger(parsed)) {
      store.submitChallengeAnswer(parsed);
    }
  };

  // Studio manipulation helpers
  const paintPixel = (row: number, col: number, value: boolean) => {
    setStudioFrames((prev) =>
      prev.map((frame, idx) => {
        if (idx !== activeFrameIdx) return frame;
        return frame.map((r, rIdx) =>
          rIdx === row ? r.map((c, cIdx) => (cIdx === col ? value : c)) : r,
        );
      }),
    );
  };

  const handleStudioPointerDown = (row: number, col: number) => {
    const curr = studioFrames[activeFrameIdx]?.[row]?.[col] ?? false;
    const nextVal = !curr;
    dragPaintValueRef.current = nextVal;
    paintPixel(row, col, nextVal);
  };

  const handleStudioPointerEnter = (row: number, col: number, buttons: number) => {
    if (buttons !== 1 || dragPaintValueRef.current === null) return;
    paintPixel(row, col, dragPaintValueRef.current);
  };

  const addStudioFrame = () => {
    if (studioFrames.length >= 4) return;
    const clone = studioFrames[activeFrameIdx].map((r) => r.slice());
    setStudioFrames((prev) => [...prev, clone]);
    setActiveFrameIdx(studioFrames.length);
  };

  const removeStudioFrame = () => {
    if (studioFrames.length <= 1) return;
    setStudioFrames((prev) => prev.filter((_, idx) => idx !== activeFrameIdx));
    setActiveFrameIdx((idx) => Math.max(0, idx - 1));
  };

  const clearStudioFrame = () => {
    setStudioFrames((prev) =>
      prev.map((f, idx) => (idx === activeFrameIdx ? emptyGrid() : f)),
    );
  };

  const invertStudioFrame = () => {
    setStudioFrames((prev) =>
      prev.map((f, idx) =>
        idx === activeFrameIdx ? f.map((r) => r.map((c) => !c)) : f,
      ),
    );
  };

  const randomizeStudioFrame = () => {
    setStudioFrames((prev) =>
      prev.map((f, idx) =>
        idx === activeFrameIdx
          ? Array.from({ length: 8 }, () =>
              Array.from({ length: 8 }, () => Math.random() < 0.38),
            )
          : f,
      ),
    );
  };

  const copyPrevStudioFrame = () => {
    if (studioFrames.length <= 1) return;
    const srcIdx = activeFrameIdx > 0 ? activeFrameIdx - 1 : studioFrames.length - 1;
    const copied = studioFrames[srcIdx].map((r) => r.slice());
    setStudioFrames((prev) =>
      prev.map((f, idx) => (idx === activeFrameIdx ? copied : f)),
    );
  };

  const compileAndRunStudio = () => {
    const framesBytes = studioFrames.map((g) => gridToBytes(g));
    setLedMode('MONITOR');
    store.compileAndRunPixelStudio(framesBytes, lang);
  };

  const activeStudioGrid = studioFrames[activeFrameIdx] ?? emptyGrid();

  return (
    <section className="panel" data-testid="datapath-panel">
      <div className="panel-header">
        <span className="panel-title">
          <Cpu size={12} className="cyan" />
          <span>{t.title}</span>
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className="muted tabular" style={{ fontSize: 10 }}>
            {t.cyclesLabel}: {cpu.cycleCount} | {t.stepsLabel}: {cpu.executedCount}
          </span>
          <span className={statusClass} data-testid="cpu-status-pill">
            {statusText}
          </span>
        </div>
      </div>

      <div className="datapath-body">
        {/* 1. FETCH -> DECODE -> EXECUTE Pipeline Strip */}
        <div className="pipeline-strip tabular">
          <div
            data-testid="phase-fetch"
            className={`phase-box ${cpu.phase === 'FETCH' ? 'phase-fetch-active' : ''}`}
          >
            <span>{t.stageFetch}</span>
          </div>
          <ArrowRight size={13} className="muted" />
          <div
            data-testid="phase-decode"
            className={`phase-box ${cpu.phase === 'DECODE' ? 'phase-decode-active' : ''}`}
          >
            <span>{t.stageDecode}</span>
          </div>
          <ArrowRight size={13} className="muted" />
          <div
            data-testid="phase-execute"
            className={`phase-box ${cpu.phase === 'EXECUTE' ? 'phase-exec-active' : ''}`}
          >
            <span>{t.stageExecute}</span>
          </div>
        </div>

        {/* 2. Registers + Flags */}
        <div className="regs-flags-wrap">
          <div className="regs-grid tabular">
            {REGISTER_NAMES.map((reg) => {
              const changed = changedSet.has(reg);
              const val = cpu.registers[reg];
              return (
                <div
                  key={reg}
                  data-testid={`reg-card-${reg}`}
                  data-changed={changed ? 'true' : 'false'}
                  className={`reg-card ${changed ? 'reg-changed' : ''}`}
                >
                  <div className="reg-top">
                    <span className="reg-name">{reg}</span>
                    <span className="muted" style={{ fontSize: 9.5 }}>
                      {toHex16(val)}
                    </span>
                  </div>
                  <div className="reg-val">{val}</div>
                </div>
              );
            })}

            <div className="reg-card reg-pc" data-testid="reg-card-PC">
              <div className="reg-top">
                <span className="reg-name cyan">PC</span>
                <span className="muted" style={{ fontSize: 9.5 }}>
                  {cpu.pcLine !== null ? `L${cpu.pcLine}` : 'EOF'}
                </span>
              </div>
              <div className="reg-val cyan">{cpu.pc}</div>
            </div>
          </div>

          <div className="flags-row tabular">
            <span className="muted" style={{ fontSize: 10 }}>
              {t.flagsTitle}:
            </span>
            {(
              [
                ['ZF', t.zfDesc, cpu.flags.ZF],
                ['NF', t.nfDesc, cpu.flags.NF],
                ['OF', t.ofDesc, cpu.flags.OF],
              ] as const
            ).map(([flag, desc, on]) => (
              <span
                key={flag}
                data-testid={`flag-${flag}`}
                className={`flag-chip ${on ? 'flag-on' : ''}`}
              >
                <strong>{flag}</strong>
                <span>{on ? '1' : '0'}</span>
                <span className="muted" style={{ fontSize: 9.5 }}>
                  ({desc})
                </span>
              </span>
            ))}
          </div>
        </div>

        {/* 3. ALU & Control Unit Operation Visualizer */}
        <div className="alu-card tabular" data-testid="alu-card">
          <div className="alu-head">
            <span className="panel-title" style={{ fontSize: 10 }}>
              {t.aluTitle}
            </span>
            {cpu.activeInstruction && (
              <span className="amber" style={{ fontSize: 10.5 }}>
                [PC={cpu.activeInstruction.pc}] {cpu.activeInstruction.raw}
              </span>
            )}
          </div>

          {cpu.runtimeError ? (
            <div className="crimson" style={{ fontSize: 11 }}>
              {localizeRuntimeError(cpu.runtimeError, lang)}
            </div>
          ) : alu ? (
            <div className="alu-flow">
              <span className="alu-node">
                {alu.leftLabel}
                {alu.leftValue !== null ? ` (${alu.leftValue})` : ''}
              </span>
              <span className="alu-op">{alu.op}</span>
              <span className="alu-node">
                {alu.rightLabel}
                {alu.rightValue !== null ? ` (${alu.rightValue})` : ''}
              </span>
              <span className="muted">→</span>
              <span className="alu-result">
                {alu.destLabel}
                {alu.result !== null ? ` = ${alu.result}` : ''}
              </span>
              {alu.branchTaken !== null && (
                <span className={`pill ${alu.branchTaken ? 'pill-emerald' : ''}`}>
                  {alu.branchTaken ? t.branchTaken : t.branchSkipped}
                </span>
              )}
            </div>
          ) : (
            <div className="muted" style={{ fontSize: 10.5 }}>
              {t.aluIdle}
            </div>
          )}
        </div>

        {/* 4. Interactive Challenge Mode Card */}
        {activeChallenge && (
          <div className="challenge-card" data-testid="challenge-card">
            <div className="challenge-head">
              <span
                className="amber"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  fontWeight: 700,
                  fontSize: 11,
                }}
              >
                <HelpCircle size={13} />
                <span>{q.badge}</span>
              </span>
              <span className="pill pill-cyan tabular">
                L{activeChallenge.line}: {activeChallenge.instructionRaw}
              </span>
            </div>

            <div className="challenge-prompt">{activeChallenge.prompt[lang]}</div>

            {!challengeFeedback ? (
              <div className="challenge-controls">
                <div className="challenge-options tabular">
                  {activeChallenge.options.map((opt, idx) => (
                    <button
                      key={opt}
                      type="button"
                      data-testid={`challenge-opt-${idx}`}
                      className="btn btn-cyan"
                      onClick={() => store.submitChallengeAnswer(opt)}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
                <div className="challenge-input-row">
                  <input
                    type="number"
                    data-testid="challenge-input"
                    className="input-mono"
                    placeholder={q.inputPlaceholder}
                    value={quizInput}
                    onChange={(e) => setQuizInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && submitManualQuiz()}
                  />
                  <button
                    type="button"
                    data-testid="challenge-submit-btn"
                    className="btn btn-amber"
                    onClick={submitManualQuiz}
                  >
                    {q.submitBtn}
                  </button>
                </div>
              </div>
            ) : (
              <div
                data-testid="challenge-feedback"
                className={`challenge-feedback ${challengeFeedback.isCorrect ? 'ok' : 'err'}`}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <strong>
                    {challengeFeedback.isCorrect
                      ? q.correctPrefix
                      : `${q.wrongPrefix} (${q.expectedLabel}: ${challengeFeedback.correctValue})`}
                  </strong>
                  <button
                    type="button"
                    data-testid="challenge-continue-btn"
                    className="btn btn-emerald"
                    onClick={() => store.continueAfterChallenge(true)}
                  >
                    {q.continueBtn}
                  </button>
                </div>
                <div style={{ fontSize: 10.5, marginTop: 3 }}>
                  {challengeFeedback.explanation[lang]}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 5. Bottom Split: 8x8 LED Matrix (Monitor / Pixel Studio + Gamepad) & Text Output Console */}
        <div className="io-split">
          <div className={`led-panel led-theme-${ledTheme}`}>
            <div className="subpanel-head">
              <div className="led-mode-tabs">
                <button
                  type="button"
                  data-testid="led-mode-monitor"
                  className={`chip-mini ${ledMode === 'MONITOR' ? 'chip-mini-active' : ''}`}
                  onClick={() => setLedMode('MONITOR')}
                >
                  {t.modeMonitor}
                </button>
                <button
                  type="button"
                  data-testid="led-mode-studio"
                  className={`chip-mini ${ledMode === 'STUDIO' ? 'chip-mini-amber' : ''}`}
                  onClick={() => setLedMode('STUDIO')}
                >
                  <Paintbrush size={9} />
                  <span>{t.modeStudio}</span>
                </button>
              </div>

              <div className="led-theme-dots" aria-label="LED Theme">
                {LED_THEMES.map((theme) => (
                  <button
                    key={theme}
                    type="button"
                    data-testid={`led-theme-${theme}`}
                    className={`theme-dot theme-dot-${theme} ${ledTheme === theme ? 'theme-dot-active' : ''}`}
                    title={t.ledThemes[theme]}
                    onClick={() => setLedTheme(theme)}
                  />
                ))}
              </div>
            </div>

            <div
              className={`led-matrix-wrap tabular ${ledMode === 'STUDIO' ? 'led-studio-mode' : ''}`}
              data-testid="led-matrix"
            >
              {Array.from({ length: 8 }).map((_, row) => {
                const addr = VRAM_START + row;
                const byteVal = cpu.ram[addr] ?? 0;
                return (
                  <div key={row} className="led-row">
                    <span className="led-row-addr">
                      {ledMode === 'STUDIO' ? `R${row}` : `0x${addr.toString(16).toUpperCase()}`}
                    </span>
                    <div className="led-row-dots">
                      {Array.from({ length: 8 }).map((__, col) => {
                        const lit =
                          ledMode === 'STUDIO'
                            ? Boolean(activeStudioGrid[row]?.[col])
                            : ((byteVal >> (7 - col)) & 1) === 1;
                        return ledMode === 'STUDIO' ? (
                          <span
                            key={col}
                            data-testid={`led-cell-${row}-${col}`}
                            data-lit={lit ? 'true' : 'false'}
                            className={`led-dot led-dot-editable ${lit ? 'led-lit' : ''}`}
                            onPointerDown={(e) => {
                              e.preventDefault();
                              handleStudioPointerDown(row, col);
                            }}
                            onPointerEnter={(e) =>
                              handleStudioPointerEnter(row, col, e.buttons)
                            }
                          />
                        ) : (
                          <span
                            key={col}
                            data-testid={`led-cell-${row}-${col}`}
                            data-lit={lit ? 'true' : 'false'}
                            className={`led-dot ${lit ? 'led-lit' : ''}`}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {ledMode === 'MONITOR' ? (
              <div className="gamepad-deck" data-testid="virtual-gamepad">
                <div className="dpad-cross">
                  <span />
                  <button
                    type="button"
                    data-testid="dpad-up"
                    className={`dpad-btn ${activeGamepadCode === 1 || gamepadVal === 1 ? 'dpad-active' : ''}`}
                    onClick={() => store.pressGamepad(1)}
                    aria-label="Up"
                  >
                    <ArrowUp size={12} />
                  </button>
                  <span />
                  <button
                    type="button"
                    data-testid="dpad-left"
                    className={`dpad-btn ${activeGamepadCode === 3 || gamepadVal === 3 ? 'dpad-active' : ''}`}
                    onClick={() => store.pressGamepad(3)}
                    aria-label="Left"
                  >
                    <ArrowLeft size={12} />
                  </button>
                  <span className="dpad-center" />
                  <button
                    type="button"
                    data-testid="dpad-right"
                    className={`dpad-btn ${activeGamepadCode === 4 || gamepadVal === 4 ? 'dpad-active' : ''}`}
                    onClick={() => store.pressGamepad(4)}
                    aria-label="Right"
                  >
                    <ArrowRight size={12} />
                  </button>
                  <span />
                  <button
                    type="button"
                    data-testid="dpad-down"
                    className={`dpad-btn ${activeGamepadCode === 2 || gamepadVal === 2 ? 'dpad-active' : ''}`}
                    onClick={() => store.pressGamepad(2)}
                    aria-label="Down"
                  >
                    <ArrowDown size={12} />
                  </button>
                  <span />
                </div>

                <div className="gamepad-meta">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <span className="muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10 }}>
                      <Gamepad2 size={11} className="cyan" />
                      <span>{t.gamepad.title}</span>
                    </span>
                    <span className="pill tabular" style={{ fontSize: 9.5 }}>
                      {t.gamepad.portPrefix}: {gamepadVal}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      data-testid="dpad-act"
                      className={`btn btn-amber dpad-act-btn ${activeGamepadCode === 5 || gamepadVal === 5 ? 'dpad-act-active' : ''}`}
                      onClick={() => store.pressGamepad(5)}
                    >
                      {t.gamepad.act}
                    </button>
                    <span className="muted" style={{ fontSize: 9.5 }}>
                      {t.gamepad.kbdHint}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="studio-deck" data-testid="pixel-studio-controls">
                <div className="studio-frames-row tabular">
                  <div style={{ display: 'flex', gap: 3 }}>
                    {studioFrames.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        data-testid={`studio-frame-${idx}`}
                        className={`chip-mini ${activeFrameIdx === idx ? 'chip-mini-amber' : ''}`}
                        onClick={() => setActiveFrameIdx(idx)}
                      >
                        {t.studio.frameLabel}
                        {idx + 1}
                      </button>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 3 }}>
                    <button
                      type="button"
                      data-testid="studio-add-frame"
                      className="chip-mini"
                      disabled={studioFrames.length >= 4}
                      onClick={addStudioFrame}
                    >
                      {t.studio.addFrame}
                    </button>
                    <button
                      type="button"
                      data-testid="studio-del-frame"
                      className="chip-mini"
                      disabled={studioFrames.length <= 1}
                      onClick={removeStudioFrame}
                    >
                      {t.studio.delFrame}
                    </button>
                  </div>
                </div>

                <div className="studio-tools-row">
                  <button
                    type="button"
                    data-testid="studio-clear-btn"
                    className="chip-mini"
                    onClick={clearStudioFrame}
                  >
                    {t.studio.clear}
                  </button>
                  <button
                    type="button"
                    data-testid="studio-invert-btn"
                    className="chip-mini"
                    onClick={invertStudioFrame}
                  >
                    {t.studio.invert}
                  </button>
                  <button
                    type="button"
                    data-testid="studio-random-btn"
                    className="chip-mini"
                    onClick={randomizeStudioFrame}
                  >
                    {t.studio.random}
                  </button>
                  <button
                    type="button"
                    data-testid="studio-copy-btn"
                    className="chip-mini"
                    disabled={studioFrames.length <= 1}
                    onClick={copyPrevStudioFrame}
                  >
                    {t.studio.copyPrev}
                  </button>
                </div>

                <button
                  type="button"
                  data-testid="studio-compile-run-btn"
                  className="btn btn-emerald"
                  style={{ width: '100%', padding: '4px 8px' }}
                  onClick={compileAndRunStudio}
                >
                  <Sparkles size={11} />
                  <span>{t.studio.compileRun}</span>
                </button>
              </div>
            )}
          </div>

          <div className="out-panel">
            <div className="subpanel-head">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Terminal size={11} className="emerald" />
                <span>{t.outTitle}</span>
              </span>
              <span className="muted tabular">{cpu.output.length}</span>
            </div>
            <div className="out-list tabular" data-testid="output-console">
              {cpu.output.length === 0 ? (
                <div className="muted" style={{ fontSize: 10.5, padding: 6 }}>
                  {t.outEmpty}
                </div>
              ) : (
                cpu.output
                  .slice()
                  .reverse()
                  .map((entry) => (
                    <div key={entry.seq} className="out-row">
                      <span className="muted">#{entry.seq}</span>
                      <span className="muted">S{entry.step}</span>
                      <span className="emerald" style={{ fontWeight: 700 }}>
                        {entry.value}
                      </span>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
