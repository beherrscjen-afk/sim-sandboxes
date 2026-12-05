import { useEffect, useSyncExternalStore } from 'react';
import {
  ActiveChallenge,
  AssembledProgram,
  CpuEngine,
  CpuSnapshot,
  GamepadCode,
  PRESET_PROGRAMS,
  PresetProgram,
  compilePixelFramesToAssembly,
  getPresetById,
} from '../engine/index.ts';
import { Lang, detectInitialLang } from './i18n.ts';

export type StepGranularity = 'INSTRUCTION' | 'CYCLE';

const SPEED_PROFILE: ReadonlyArray<{ intervalMs: number; batch: number }> = [
  { intervalMs: 550, batch: 1 }, // 1x
  { intervalMs: 320, batch: 1 }, // 2x
  { intervalMs: 180, batch: 1 }, // 3x
  { intervalMs: 110, batch: 1 }, // 4x
  { intervalMs: 70, batch: 1 }, // 5x
  { intervalMs: 50, batch: 1 }, // 6x
  { intervalMs: 50, batch: 2 }, // 7x
  { intervalMs: 50, batch: 4 }, // 8x
  { intervalMs: 45, batch: 6 }, // 9x
  { intervalMs: 40, batch: 10 }, // 10x
];

export interface SandboxState {
  cpu: CpuSnapshot;
  program: AssembledProgram;
  presetId: string;
  customEdited: boolean;
  isPixelBuild: boolean;
  source: string;
  dirtySource: boolean;
  running: boolean;
  speed: number; // 1..10
  stepMode: StepGranularity;
  challengeEnabled: boolean;
  activeChallenge: ActiveChallenge | null;
  challengeFeedback: {
    submittedValue: number;
    isCorrect: boolean;
    correctValue: number;
    explanation: { zh: string; en: string };
  } | null;
  quizCorrectCount: number;
  quizTotalCount: number;
  activeGamepadCode: GamepadCode | null;
}

class CpuSandboxStore {
  private readonly engine: CpuEngine;
  private presetId = PRESET_PROGRAMS[0].id;
  private customEdited = false;
  private isPixelBuild = false;
  private compiledPixelPair: { sourceZh: string; sourceEn: string } | null = null;
  private source: string;
  private dirtySource = false;
  private running = false;
  private speed = PRESET_PROGRAMS[0].defaultSpeed ?? 9;
  private stepMode: StepGranularity = 'INSTRUCTION';
  private challengeEnabled = false;
  private activeChallenge: ActiveChallenge | null = null;
  private challengeFeedback: SandboxState['challengeFeedback'] = null;
  private quizCorrectCount = 0;
  private quizTotalCount = 0;
  private activeGamepadCode: GamepadCode | null = null;

  private timerId: number | null = null;
  private gamepadFlashTimer: number | null = null;
  private readonly listeners = new Set<() => void>();
  private state: SandboxState;

  constructor() {
    const initLang = detectInitialLang();
    const first = PRESET_PROGRAMS[0];
    const initSrc = initLang === 'zh' ? first.sourceZh : first.sourceEn;
    this.source = initSrc;
    this.engine = new CpuEngine(initSrc);
    this.engine.setRealtimeMode(Boolean(first.realtime));
    this.state = this.buildState();
  }

  private buildState(): SandboxState {
    return {
      cpu: this.engine.getSnapshot(),
      program: this.engine.getProgram(),
      presetId: this.presetId,
      customEdited: this.customEdited,
      isPixelBuild: this.isPixelBuild,
      source: this.source,
      dirtySource: this.dirtySource,
      running: this.running,
      speed: this.speed,
      stepMode: this.stepMode,
      challengeEnabled: this.challengeEnabled,
      activeChallenge: this.activeChallenge,
      challengeFeedback: this.challengeFeedback,
      quizCorrectCount: this.quizCorrectCount,
      quizTotalCount: this.quizTotalCount,
      activeGamepadCode: this.activeGamepadCode,
    };
  }

  private publish(): void {
    this.state = this.buildState();
    for (const fn of this.listeners) fn();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): SandboxState => this.state;

  private getActivePreset(): PresetProgram | null {
    return this.customEdited || this.isPixelBuild ? null : getPresetById(this.presetId);
  }

  syncLanguageWithoutReset(lang: Lang): void {
    if (this.dirtySource) return;
    let targetSrc: string | null = null;
    if (this.isPixelBuild && this.compiledPixelPair) {
      targetSrc = lang === 'zh' ? this.compiledPixelPair.sourceZh : this.compiledPixelPair.sourceEn;
    } else if (!this.customEdited) {
      const preset = getPresetById(this.presetId);
      targetSrc = lang === 'zh' ? preset.sourceZh : preset.sourceEn;
    }
    if (!targetSrc || this.source === targetSrc) return;
    const ok = this.engine.refreshSourceTextIfEquivalent(targetSrc);
    if (ok) {
      this.source = targetSrc;
      this.publish();
    }
  }

  selectPreset(presetId: string, lang: Lang): void {
    this.stop();
    const preset = getPresetById(presetId);
    this.presetId = preset.id;
    this.customEdited = false;
    this.isPixelBuild = false;
    this.compiledPixelPair = null;
    this.source = lang === 'zh' ? preset.sourceZh : preset.sourceEn;
    this.dirtySource = false;
    this.activeChallenge = null;
    this.challengeFeedback = null;
    this.speed = preset.defaultSpeed ?? this.speed;
    this.engine.setRealtimeMode(Boolean(preset.realtime));
    this.engine.loadProgram(this.source, false);
    this.publish();
  }

  compileAndRunPixelStudio(framesBytes: readonly (readonly number[])[], lang: Lang): void {
    this.stop();
    const compiled = compilePixelFramesToAssembly(framesBytes);
    this.compiledPixelPair = {
      sourceZh: compiled.sourceZh,
      sourceEn: compiled.sourceEn,
    };
    this.customEdited = false;
    this.isPixelBuild = true;
    this.source = lang === 'zh' ? compiled.sourceZh : compiled.sourceEn;
    this.dirtySource = false;
    this.activeChallenge = null;
    this.challengeFeedback = null;
    this.engine.setRealtimeMode(true);
    this.speed = Math.max(this.speed, 9);
    this.engine.loadProgram(this.source, false);
    this.start();
  }

  editSource(nextSource: string): void {
    this.source = nextSource;
    this.customEdited = true;
    this.isPixelBuild = false;
    this.compiledPixelPair = null;
    this.dirtySource = true;
    this.publish();
  }

  assembleAndLoad(): void {
    this.stop();
    this.activeChallenge = null;
    this.challengeFeedback = null;
    this.dirtySource = false;
    this.engine.loadProgram(this.source, true);
    this.publish();
  }

  toggleBreakpoint(line: number): void {
    this.engine.toggleBreakpoint(line);
    this.publish();
  }

  toggleRealtimeMode(): void {
    this.engine.setRealtimeMode(!this.engine.getRealtimeMode());
    this.publish();
  }

  pressGamepad(code: GamepadCode): void {
    this.engine.setGamepadInput(code);
    this.activeGamepadCode = code;
    if (this.gamepadFlashTimer !== null) {
      window.clearTimeout(this.gamepadFlashTimer);
    }
    this.gamepadFlashTimer = window.setTimeout(() => {
      this.activeGamepadCode = null;
      this.gamepadFlashTimer = null;
      this.publish();
    }, 150);
    this.publish();
  }

  setStepMode(mode: StepGranularity): void {
    this.stepMode = mode;
    this.publish();
  }

  setSpeed(speed: number): void {
    const clamped = Math.max(1, Math.min(10, Math.round(speed)));
    if (this.speed === clamped) return;
    this.speed = clamped;
    if (this.running) {
      this.restartTimer();
    } else {
      this.publish();
    }
  }

  setChallengeEnabled(enabled: boolean): void {
    this.challengeEnabled = enabled;
    if (!enabled) {
      this.activeChallenge = null;
      this.challengeFeedback = null;
    }
    this.publish();
  }

  submitChallengeAnswer(answer: number): void {
    if (!this.activeChallenge || this.challengeFeedback) return;
    const isCorrect = answer === this.activeChallenge.correctValue;
    this.quizTotalCount += 1;
    if (isCorrect) this.quizCorrectCount += 1;
    this.challengeFeedback = {
      submittedValue: answer,
      isCorrect,
      correctValue: this.activeChallenge.correctValue,
      explanation: this.activeChallenge.explanation,
    };
    this.engine.stepInstruction();
    this.publish();
  }

  continueAfterChallenge(resumeRun = true): void {
    this.activeChallenge = null;
    this.challengeFeedback = null;
    if (resumeRun && !this.engine.getSnapshot().halted) {
      this.start();
    } else {
      this.publish();
    }
  }

  stepForward(): void {
    if (this.running) this.stop();
    if (this.activeChallenge && !this.challengeFeedback) return;
    this.activeChallenge = null;
    this.challengeFeedback = null;

    if (this.dirtySource) {
      this.assembleAndLoad();
    }
    if (!this.engine.getProgram().ok) return;

    const preset = this.getActivePreset();
    if (this.challengeEnabled && preset && this.stepMode === 'INSTRUCTION') {
      const res = this.engine.runTick('INSTRUCTION', preset.checkpoints, true);
      if (res.paused && res.challenge) {
        this.activeChallenge = res.challenge;
      }
    } else if (this.stepMode === 'CYCLE') {
      this.engine.stepCycle();
    } else {
      this.engine.stepInstruction();
    }
    this.publish();
  }

  stepBack(): void {
    if (this.running) this.stop();
    this.activeChallenge = null;
    this.challengeFeedback = null;
    this.engine.stepBack();
    this.publish();
  }

  reset(): void {
    this.stop();
    this.activeChallenge = null;
    this.challengeFeedback = null;
    if (this.dirtySource) {
      this.dirtySource = false;
      this.engine.loadProgram(this.source, true);
    } else {
      this.engine.reset();
    }
    this.publish();
  }

  start(): void {
    if (this.dirtySource) {
      this.assembleAndLoad();
    }
    if (!this.engine.getProgram().ok) return;
    if (this.engine.getSnapshot().halted) {
      this.engine.reset();
    }
    if (this.activeChallenge) {
      this.activeChallenge = null;
      this.challengeFeedback = null;
    }
    this.running = true;
    this.restartTimer();
  }

  stop(): void {
    const was = this.running;
    this.running = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (was) this.publish();
  }

  private restartTimer(): void {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
    }
    const profile = SPEED_PROFILE[this.speed - 1] ?? SPEED_PROFILE[2];
    this.timerId = window.setInterval(this.onTick, profile.intervalMs);
    this.publish();
  }

  private onTick = (): void => {
    if (!this.running) return;
    const preset = this.getActivePreset();
    const profile = SPEED_PROFILE[this.speed - 1] ?? SPEED_PROFILE[2];
    const batchCount = this.stepMode === 'CYCLE' ? 1 : profile.batch;

    for (let i = 0; i < batchCount; i += 1) {
      const res = this.engine.runTick(
        this.stepMode,
        preset ? preset.checkpoints : [],
        this.challengeEnabled,
      );
      if (res.paused) {
        this.running = false;
        if (this.timerId !== null) {
          window.clearInterval(this.timerId);
          this.timerId = null;
        }
        if (res.challenge) {
          this.activeChallenge = res.challenge;
          this.challengeFeedback = null;
        }
        break;
      }
    }
    this.publish();
  };

  destroy(): void {
    this.stop();
    if (this.gamepadFlashTimer !== null) {
      window.clearTimeout(this.gamepadFlashTimer);
      this.gamepadFlashTimer = null;
    }
    this.listeners.clear();
  }
}

let sharedStore: CpuSandboxStore | null = null;

export function getCpuStore(): CpuSandboxStore {
  if (!sharedStore) {
    sharedStore = new CpuSandboxStore();
  }
  return sharedStore;
}

export function useCpuStore<T>(selector: (state: SandboxState) => T): T {
  const store = getCpuStore();
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getSnapshot()),
    () => selector(store.getSnapshot()),
  );
}

export function useCpuLanguageSync(lang: Lang): void {
  const store = getCpuStore();
  useEffect(() => {
    store.syncLanguageWithoutReset(lang);
  }, [lang, store]);
}
