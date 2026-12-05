import { assemble } from './assembler.ts';
import {
  ActiveChallenge,
  AluTrace,
  AssembledProgram,
  ChallengeCheckpointDef,
  CpuFlags,
  CpuPhase,
  CpuRuntimeError,
  CpuSnapshot,
  DEFAULT_MAX_STEPS,
  GAMEPAD_PORT_ADDR,
  GamepadCode,
  HaltReason,
  Instruction,
  MAX_HISTORY_SNAPSHOTS,
  MAX_OUTPUT_ENTRIES,
  Operand,
  OutputEntry,
  PauseReason,
  RAM_SIZE,
  RegisterName,
  toUint8,
  wrapInt16,
} from './types.ts';

interface CpuHistoryFrame {
  registers: Record<RegisterName, number>;
  pc: number;
  flags: CpuFlags;
  ram: number[];
  phase: CpuPhase;
  halted: boolean;
  haltReason: HaltReason;
  pauseReason: PauseReason;
  runtimeError: CpuRuntimeError | null;
  cycleCount: number;
  executedCount: number;
  activeInstruction: Instruction | null;
  changedRegisters: RegisterName[];
  lastMemReadAddr: number | null;
  lastMemWriteAddr: number | null;
  aluTrace: AluTrace | null;
  output: OutputEntry[];
  lineVisits: Array<[number, number]>;
  triggeredCheckpoints: string[];
}

export interface RunStepResult {
  snapshot: CpuSnapshot;
  paused: boolean;
  pauseReason: PauseReason;
  challenge: ActiveChallenge | null;
}

export class CpuEngine {
  private program: AssembledProgram;
  private registers: Record<RegisterName, number> = { R0: 0, R1: 0, R2: 0, R3: 0 };
  private pc = 0;
  private flags: CpuFlags = { ZF: false, NF: false, OF: false };
  private ram: number[] = new Array<number>(RAM_SIZE).fill(0);
  private phase: CpuPhase = 'READY';
  private halted = false;
  private haltReason: HaltReason = 'NONE';
  private pauseReason: PauseReason = 'NONE';
  private runtimeError: CpuRuntimeError | null = null;
  private cycleCount = 0;
  private executedCount = 0;
  private activeInstruction: Instruction | null = null;
  private changedRegisters: RegisterName[] = [];
  private lastMemReadAddr: number | null = null;
  private lastMemWriteAddr: number | null = null;
  private aluTrace: AluTrace | null = null;
  private output: OutputEntry[] = [];
  private maxSteps: number;
  private realtimeMode = false;

  private readonly breakpoints = new Set<number>();
  private skipBreakpointLineOnce: number | null = null;
  private lineVisits = new Map<number, number>();
  private triggeredCheckpoints = new Set<string>();
  private history: CpuHistoryFrame[] = [];

  constructor(source = 'HALT', maxSteps = DEFAULT_MAX_STEPS) {
    this.maxSteps = maxSteps;
    this.program = assemble(source);
    this.applyInitialMemory();
  }

  getProgram(): AssembledProgram {
    return this.program;
  }

  setMaxSteps(maxSteps: number): void {
    if (Number.isSafeInteger(maxSteps) && maxSteps >= 1) {
      this.maxSteps = maxSteps;
    }
  }

  setRealtimeMode(enabled: boolean): void {
    this.realtimeMode = enabled;
  }

  getRealtimeMode(): boolean {
    return this.realtimeMode;
  }

  setGamepadInput(code: GamepadCode): void {
    this.ram[GAMEPAD_PORT_ADDR] = toUint8(code);
  }

  getGamepadInput(): number {
    return this.ram[GAMEPAD_PORT_ADDR] ?? 0;
  }

  loadProgram(source: string, preserveBreakpoints = false): AssembledProgram {
    const assembled = assemble(source);
    this.program = assembled;
    if (!preserveBreakpoints) {
      this.breakpoints.clear();
    }
    this.reset();
    return assembled;
  }

  /**
   * Swap comments/text cleanly only if instructions & lineToPc are identical
   * (used for language hot-switching preset comments without resetting state).
   */
  refreshSourceTextIfEquivalent(source: string): boolean {
    const next = assemble(source);
    if (!next.ok || next.instructions.length !== this.program.instructions.length) {
      return false;
    }
    for (let i = 0; i < next.instructions.length; i += 1) {
      const a = this.program.instructions[i];
      const b = next.instructions[i];
      if (a.line !== b.line || a.opcode !== b.opcode) return false;
    }
    this.program = next;
    if (this.activeInstruction) {
      this.activeInstruction = next.instructions[this.activeInstruction.pc] ?? this.activeInstruction;
    }
    return true;
  }

  reset(): void {
    this.registers = { R0: 0, R1: 0, R2: 0, R3: 0 };
    this.pc = 0;
    this.flags = { ZF: false, NF: false, OF: false };
    this.ram = new Array<number>(RAM_SIZE).fill(0);
    this.applyInitialMemory();
    this.phase = this.program.ok && this.program.instructions.length > 0 ? 'READY' : 'HALTED';
    this.halted = !this.program.ok || this.program.instructions.length === 0;
    this.haltReason = 'NONE';
    this.pauseReason = 'NONE';
    this.runtimeError = null;
    this.cycleCount = 0;
    this.executedCount = 0;
    this.activeInstruction = null;
    this.changedRegisters = [];
    this.lastMemReadAddr = null;
    this.lastMemWriteAddr = null;
    this.aluTrace = null;
    this.output = [];
    this.skipBreakpointLineOnce = null;
    this.lineVisits.clear();
    this.triggeredCheckpoints.clear();
    this.history = [];
  }

  private applyInitialMemory(): void {
    if (!this.program.ok) return;
    for (const entry of this.program.initialMemory) {
      if (entry.addr >= 0 && entry.addr < RAM_SIZE) {
        this.ram[entry.addr] = toUint8(entry.value);
      }
    }
  }

  toggleBreakpoint(line: number): readonly number[] {
    if (this.breakpoints.has(line)) {
      this.breakpoints.delete(line);
      if (this.skipBreakpointLineOnce === line) {
        this.skipBreakpointLineOnce = null;
      }
    } else {
      this.breakpoints.add(line);
    }
    return this.getBreakpoints();
  }

  setBreakpoints(lines: readonly number[]): void {
    this.breakpoints.clear();
    for (const l of lines) {
      if (Number.isSafeInteger(l) && l >= 1) this.breakpoints.add(l);
    }
    this.skipBreakpointLineOnce = null;
  }

  getBreakpoints(): readonly number[] {
    return Array.from(this.breakpoints).sort((a, b) => a - b);
  }

  private captureFrame(): CpuHistoryFrame {
    return {
      registers: { ...this.registers },
      pc: this.pc,
      flags: { ...this.flags },
      ram: this.ram.slice(),
      phase: this.phase,
      halted: this.halted,
      haltReason: this.haltReason,
      pauseReason: this.pauseReason,
      runtimeError: this.runtimeError ? { ...this.runtimeError } : null,
      cycleCount: this.cycleCount,
      executedCount: this.executedCount,
      activeInstruction: this.activeInstruction,
      changedRegisters: this.changedRegisters.slice(),
      lastMemReadAddr: this.lastMemReadAddr,
      lastMemWriteAddr: this.lastMemWriteAddr,
      aluTrace: this.aluTrace ? { ...this.aluTrace } : null,
      output: this.output.map((o) => ({ ...o })),
      lineVisits: Array.from(this.lineVisits.entries()),
      triggeredCheckpoints: Array.from(this.triggeredCheckpoints),
    };
  }

  private pushHistoryFrame(): void {
    this.history.push(this.captureFrame());
    if (this.history.length > MAX_HISTORY_SNAPSHOTS) {
      this.history.shift();
    }
  }

  private restoreFrame(frame: CpuHistoryFrame): void {
    this.registers = { ...frame.registers };
    this.pc = frame.pc;
    this.flags = { ...frame.flags };
    this.ram = frame.ram.slice();
    this.phase = frame.phase;
    this.halted = frame.halted;
    this.haltReason = frame.haltReason;
    this.pauseReason = frame.pauseReason;
    this.runtimeError = frame.runtimeError ? { ...frame.runtimeError } : null;
    this.cycleCount = frame.cycleCount;
    this.executedCount = frame.executedCount;
    this.activeInstruction = frame.activeInstruction;
    this.changedRegisters = frame.changedRegisters.slice();
    this.lastMemReadAddr = frame.lastMemReadAddr;
    this.lastMemWriteAddr = frame.lastMemWriteAddr;
    this.aluTrace = frame.aluTrace ? { ...frame.aluTrace } : null;
    this.output = frame.output.map((o) => ({ ...o }));
    this.lineVisits = new Map(frame.lineVisits);
    this.triggeredCheckpoints = new Set(frame.triggeredCheckpoints);
    this.skipBreakpointLineOnce = null;
  }

  canStepBack(): boolean {
    return this.history.length > 0;
  }

  stepBack(): CpuSnapshot {
    const frame = this.history.pop();
    if (frame) {
      this.restoreFrame(frame);
    }
    return this.getSnapshot();
  }

  private evalScalarOperand(op: Operand): number {
    if (op.kind === 'REG') return this.registers[op.reg];
    if (op.kind === 'IMM') return op.value;
    if (op.kind === 'LABEL') return op.targetPc;
    return 0;
  }

  private formatOperandLabel(op: Operand): string {
    if (op.kind === 'REG') return op.reg;
    if (op.kind === 'IMM') return String(op.value);
    if (op.kind === 'LABEL') return op.name;
    if (op.kind === 'MEM_DIRECT') return `[${op.addr}]`;
    const off = op.offset === 0 ? '' : op.offset > 0 ? `+${op.offset}` : `${op.offset}`;
    return `[${op.base}${off}]`;
  }

  private resolveMemoryAddr(op: Operand): number {
    if (op.kind === 'MEM_DIRECT') return op.addr;
    if (op.kind === 'MEM_REG') return this.registers[op.base] + op.offset;
    return -1;
  }

  private buildDecodePreview(instr: Instruction): AluTrace {
    const { opcode, operands } = instr;
    switch (opcode) {
      case 'MOV': {
        const dst = operands[0] as Extract<Operand, { kind: 'REG' }>;
        const val = this.evalScalarOperand(operands[1]);
        return {
          op: opcode,
          leftLabel: dst.reg,
          leftValue: this.registers[dst.reg],
          rightLabel: this.formatOperandLabel(operands[1]),
          rightValue: val,
          result: val,
          destLabel: dst.reg,
          branchTaken: null,
          flagsWritten: false,
        };
      }
      case 'ADD':
      case 'SUB':
      case 'MUL': {
        const dst = operands[0] as Extract<Operand, { kind: 'REG' }>;
        const a = this.registers[dst.reg];
        const b = this.evalScalarOperand(operands[1]);
        const raw = opcode === 'ADD' ? a + b : opcode === 'SUB' ? a - b : a * b;
        return {
          op: opcode,
          leftLabel: dst.reg,
          leftValue: a,
          rightLabel: this.formatOperandLabel(operands[1]),
          rightValue: b,
          result: wrapInt16(raw).value,
          destLabel: dst.reg,
          branchTaken: null,
          flagsWritten: true,
        };
      }
      case 'AND':
      case 'OR':
      case 'XOR':
      case 'SHL':
      case 'SHR': {
        const dst = operands[0] as Extract<Operand, { kind: 'REG' }>;
        const a = this.registers[dst.reg];
        const b = this.evalScalarOperand(operands[1]);
        const res = this.computeBitwise(opcode, a, b);
        return {
          op: opcode,
          leftLabel: dst.reg,
          leftValue: a,
          rightLabel: this.formatOperandLabel(operands[1]),
          rightValue: b,
          result: res.value,
          destLabel: dst.reg,
          branchTaken: null,
          flagsWritten: true,
        };
      }
      case 'CMP': {
        const a = this.evalScalarOperand(operands[0]);
        const b = this.evalScalarOperand(operands[1]);
        return {
          op: opcode,
          leftLabel: this.formatOperandLabel(operands[0]),
          leftValue: a,
          rightLabel: this.formatOperandLabel(operands[1]),
          rightValue: b,
          result: wrapInt16(a - b).value,
          destLabel: 'FLAGS',
          branchTaken: null,
          flagsWritten: true,
        };
      }
      case 'LOAD': {
        const dst = operands[0] as Extract<Operand, { kind: 'REG' }>;
        const addr = this.resolveMemoryAddr(operands[1]);
        const val = addr >= 0 && addr < RAM_SIZE ? this.ram[addr] : null;
        return {
          op: opcode,
          leftLabel: dst.reg,
          leftValue: this.registers[dst.reg],
          rightLabel: `RAM[${addr}]`,
          rightValue: val,
          result: val,
          destLabel: dst.reg,
          branchTaken: null,
          flagsWritten: false,
        };
      }
      case 'STORE': {
        const src = operands[0] as Extract<Operand, { kind: 'REG' }>;
        const addr = this.resolveMemoryAddr(operands[1]);
        const byteVal = toUint8(this.registers[src.reg]);
        return {
          op: opcode,
          leftLabel: src.reg,
          leftValue: this.registers[src.reg],
          rightLabel: `RAM[${addr}]`,
          rightValue: byteVal,
          result: byteVal,
          destLabel: `RAM[${addr}]`,
          branchTaken: null,
          flagsWritten: false,
        };
      }
      case 'JMP':
      case 'JZ':
      case 'JNZ':
      case 'JN': {
        const target = this.evalScalarOperand(operands[0]);
        const taken =
          opcode === 'JMP'
            ? true
            : opcode === 'JZ'
              ? this.flags.ZF
              : opcode === 'JNZ'
                ? !this.flags.ZF
                : this.flags.NF;
        return {
          op: opcode,
          leftLabel: 'PC',
          leftValue: this.pc,
          rightLabel: this.formatOperandLabel(operands[0]),
          rightValue: target,
          result: taken ? target : this.pc + 1,
          destLabel: 'PC',
          branchTaken: taken,
          flagsWritten: false,
        };
      }
      case 'OUT': {
        const val = this.evalScalarOperand(operands[0]);
        return {
          op: opcode,
          leftLabel: this.formatOperandLabel(operands[0]),
          leftValue: val,
          rightLabel: 'OUT',
          rightValue: val,
          result: val,
          destLabel: 'CONSOLE',
          branchTaken: null,
          flagsWritten: false,
        };
      }
      case 'HALT': {
        return {
          op: opcode,
          leftLabel: 'CPU',
          leftValue: null,
          rightLabel: 'STOP',
          rightValue: null,
          result: null,
          destLabel: 'HALT',
          branchTaken: null,
          flagsWritten: false,
        };
      }
    }
  }

  private computeBitwise(
    opcode: 'AND' | 'OR' | 'XOR' | 'SHL' | 'SHR',
    a: number,
    b: number,
  ): { value: number; zf: boolean; nf: boolean; of: boolean } {
    const ua = a & 0xffff;
    const ub = b & 0xffff;
    let raw: number;
    if (opcode === 'AND') {
      raw = ua & ub;
    } else if (opcode === 'OR') {
      raw = ua | ub;
    } else if (opcode === 'XOR') {
      raw = ua ^ ub;
    } else if (opcode === 'SHL') {
      raw = b < 0 ? 0 : b >= 16 ? 0 : (ua << b) & 0xffff;
    } else {
      raw = b < 0 ? 0 : b >= 16 ? 0 : ua >>> b;
    }
    const wrapped = wrapInt16(raw);
    return {
      value: wrapped.value,
      zf: wrapped.zf,
      nf: wrapped.nf,
      of: false,
    };
  }

  private performExecute(instr: Instruction): void {
    const { opcode, operands, line } = instr;
    this.changedRegisters = [];
    this.lastMemReadAddr = null;
    this.lastMemWriteAddr = null;
    this.pauseReason = 'NONE';
    this.skipBreakpointLineOnce = null;

    // Record line visit count
    const visits = (this.lineVisits.get(line) ?? 0) + 1;
    this.lineVisits.set(line, visits);

    const trace = this.buildDecodePreview(instr);
    this.aluTrace = trace;

    let nextPc = this.pc + 1;

    switch (opcode) {
      case 'MOV': {
        const dst = (operands[0] as Extract<Operand, { kind: 'REG' }>).reg;
        const val = wrapInt16(this.evalScalarOperand(operands[1])).value;
        this.registers[dst] = val;
        this.changedRegisters = [dst];
        break;
      }
      case 'ADD':
      case 'SUB':
      case 'MUL': {
        const dst = (operands[0] as Extract<Operand, { kind: 'REG' }>).reg;
        const a = this.registers[dst];
        const b = this.evalScalarOperand(operands[1]);
        const raw = opcode === 'ADD' ? a + b : opcode === 'SUB' ? a - b : a * b;
        const res = wrapInt16(raw);
        this.registers[dst] = res.value;
        this.flags = { ZF: res.zf, NF: res.nf, OF: res.of };
        this.changedRegisters = [dst];
        break;
      }
      case 'AND':
      case 'OR':
      case 'XOR':
      case 'SHL':
      case 'SHR': {
        const dst = (operands[0] as Extract<Operand, { kind: 'REG' }>).reg;
        const a = this.registers[dst];
        const b = this.evalScalarOperand(operands[1]);
        const res = this.computeBitwise(opcode, a, b);
        this.registers[dst] = res.value;
        this.flags = { ZF: res.zf, NF: res.nf, OF: res.of };
        this.changedRegisters = [dst];
        break;
      }
      case 'CMP': {
        const a = this.evalScalarOperand(operands[0]);
        const b = this.evalScalarOperand(operands[1]);
        const res = wrapInt16(a - b);
        this.flags = { ZF: res.zf, NF: res.nf, OF: res.of };
        break;
      }
      case 'LOAD': {
        const dst = (operands[0] as Extract<Operand, { kind: 'REG' }>).reg;
        const addr = this.resolveMemoryAddr(operands[1]);
        if (addr < 0 || addr >= RAM_SIZE) {
          this.triggerRuntimeError(line, addr, `Memory read address ${addr} out of [0, ${RAM_SIZE - 1}].`);
          return;
        }
        const byteVal = this.ram[addr];
        this.registers[dst] = byteVal;
        this.changedRegisters = [dst];
        this.lastMemReadAddr = addr;
        break;
      }
      case 'STORE': {
        const src = (operands[0] as Extract<Operand, { kind: 'REG' }>).reg;
        const addr = this.resolveMemoryAddr(operands[1]);
        if (addr < 0 || addr >= RAM_SIZE) {
          this.triggerRuntimeError(line, addr, `Memory write address ${addr} out of [0, ${RAM_SIZE - 1}].`);
          return;
        }
        const byteVal = toUint8(this.registers[src]);
        this.ram[addr] = byteVal;
        this.lastMemWriteAddr = addr;
        break;
      }
      case 'JMP':
      case 'JZ':
      case 'JNZ':
      case 'JN': {
        const target = this.evalScalarOperand(operands[0]);
        if (trace.branchTaken) {
          nextPc = target;
        }
        break;
      }
      case 'OUT': {
        const val = this.evalScalarOperand(operands[0]);
        this.output.push({
          seq: this.output.length + 1,
          step: this.executedCount + 1,
          pc: this.pc,
          line,
          value: val,
        });
        if (this.output.length > MAX_OUTPUT_ENTRIES) {
          this.output = this.output.slice(-MAX_OUTPUT_ENTRIES);
        }
        break;
      }
      case 'HALT': {
        this.executedCount += 1;
        this.pc = nextPc;
        this.halted = true;
        this.haltReason = 'HALT_INSTR';
        this.pauseReason = 'HALTED';
        this.phase = 'HALTED';
        return;
      }
    }

    this.executedCount += 1;
    this.pc = nextPc;
    this.phase = 'EXECUTE';
  }

  private triggerRuntimeError(line: number, addr: number, message: string): void {
    this.halted = true;
    this.haltReason = 'RUNTIME_ERROR';
    this.pauseReason = 'HALTED';
    this.phase = 'HALTED';
    this.runtimeError = {
      code: 'MEMORY_OUT_OF_BOUNDS',
      line,
      addr,
      message,
    };
  }

  private checkTerminalConditionsBeforeFetch(): boolean {
    if (!this.program.ok) {
      this.halted = true;
      this.phase = 'HALTED';
      this.pauseReason = 'HALTED';
      return true;
    }
    if (this.pc < 0 || this.pc >= this.program.instructions.length) {
      this.pushHistoryFrame();
      this.halted = true;
      this.haltReason = 'EOF';
      this.pauseReason = 'HALTED';
      this.phase = 'HALTED';
      return true;
    }
    if (!this.realtimeMode && this.executedCount >= this.maxSteps) {
      this.pushHistoryFrame();
      this.halted = true;
      this.haltReason = 'MAX_STEPS_EXCEEDED';
      this.pauseReason = 'HALTED';
      this.phase = 'HALTED';
      return true;
    }
    return false;
  }

  /** Advance one micro-phase: FETCH -> DECODE -> EXECUTE */
  stepCycle(): CpuSnapshot {
    if (this.halted) return this.getSnapshot();

    if (this.phase === 'READY' || this.phase === 'EXECUTE') {
      if (this.checkTerminalConditionsBeforeFetch()) {
        return this.getSnapshot();
      }
      this.pushHistoryFrame();
      this.phase = 'FETCH';
      this.activeInstruction = this.program.instructions[this.pc];
      this.cycleCount += 1;
      this.changedRegisters = [];
      this.lastMemReadAddr = null;
      this.lastMemWriteAddr = null;
      this.aluTrace = null;
      this.pauseReason = 'NONE';
      return this.getSnapshot();
    }

    if (this.phase === 'FETCH') {
      this.pushHistoryFrame();
      this.phase = 'DECODE';
      this.cycleCount += 1;
      if (this.activeInstruction) {
        this.aluTrace = this.buildDecodePreview(this.activeInstruction);
      }
      return this.getSnapshot();
    }

    // this.phase === 'DECODE'
    this.pushHistoryFrame();
    this.cycleCount += 1;
    if (this.activeInstruction) {
      this.performExecute(this.activeInstruction);
    }
    return this.getSnapshot();
  }

  /** Execute one complete instruction (or finish current mid-instruction cycle through EXECUTE) */
  stepInstruction(): CpuSnapshot {
    if (this.halted) return this.getSnapshot();

    if (this.phase === 'READY' || this.phase === 'EXECUTE') {
      if (this.checkTerminalConditionsBeforeFetch()) {
        return this.getSnapshot();
      }
      this.pushHistoryFrame();
      const instr = this.program.instructions[this.pc];
      this.activeInstruction = instr;
      this.cycleCount += 3;
      this.performExecute(instr);
      return this.getSnapshot();
    }

    // Mid-instruction (FETCH or DECODE): push ONE frame and finish execution
    this.pushHistoryFrame();
    const extraCycles = this.phase === 'FETCH' ? 2 : 1;
    this.cycleCount += extraCycles;
    if (this.activeInstruction) {
      this.performExecute(this.activeInstruction);
    }
    return this.getSnapshot();
  }

  /**
   * Used by continuous Run loop: respects line breakpoints & optional Challenge Mode checkpoints
   * BEFORE executing the instruction at PC.
   */
  runTick(
    stepMode: 'INSTRUCTION' | 'CYCLE',
    checkpoints: readonly ChallengeCheckpointDef[] = [],
    challengeEnabled = false,
  ): RunStepResult {
    if (this.halted) {
      return {
        snapshot: this.getSnapshot(),
        paused: true,
        pauseReason: 'HALTED',
        challenge: null,
      };
    }

    // Check breakpoints & challenge checkpoints when starting a new instruction
    if (this.phase === 'READY' || this.phase === 'EXECUTE') {
      if (this.checkTerminalConditionsBeforeFetch()) {
        return {
          snapshot: this.getSnapshot(),
          paused: true,
          pauseReason: 'HALTED',
          challenge: null,
        };
      }

      const nextInstr = this.program.instructions[this.pc];

      if (
        this.breakpoints.has(nextInstr.line) &&
        this.skipBreakpointLineOnce !== nextInstr.line
      ) {
        this.skipBreakpointLineOnce = nextInstr.line;
        this.activeInstruction = nextInstr;
        this.pauseReason = 'BREAKPOINT';
        return {
          snapshot: this.getSnapshot(),
          paused: true,
          pauseReason: 'BREAKPOINT',
          challenge: null,
        };
      }

      if (challengeEnabled && checkpoints.length > 0) {
        const nextVisit = (this.lineVisits.get(nextInstr.line) ?? 0) + 1;
        const cp = checkpoints.find(
          (c) =>
            c.line === nextInstr.line &&
            c.visitNumber === nextVisit &&
            !this.triggeredCheckpoints.has(c.id),
        );
        if (cp) {
          this.triggeredCheckpoints.add(cp.id);
          // Advance visibly to DECODE stage so user sees instruction & inputs before predicting EXECUTE!
          this.pushHistoryFrame();
          this.phase = 'DECODE';
          this.activeInstruction = nextInstr;
          this.cycleCount += 2;
          this.changedRegisters = [];
          this.lastMemReadAddr = null;
          this.lastMemWriteAddr = null;
          this.aluTrace = this.buildDecodePreview(nextInstr);
          this.pauseReason = 'CHALLENGE';

          const challenge = this.buildActiveChallenge(cp, nextInstr);
          return {
            snapshot: this.getSnapshot(),
            paused: true,
            pauseReason: 'CHALLENGE',
            challenge,
          };
        }
      }
    }

    if (stepMode === 'CYCLE') {
      this.stepCycle();
    } else {
      this.stepInstruction();
    }

    return {
      snapshot: this.getSnapshot(),
      paused: this.halted,
      pauseReason: this.halted ? 'HALTED' : 'NONE',
      challenge: null,
    };
  }

  private buildActiveChallenge(
    cp: ChallengeCheckpointDef,
    nextInstr: Instruction,
  ): ActiveChallenge {
    // Clone current state into a disposable engine to compute the exact deterministic outcome
    const probe = new CpuEngine();
    probe.program = this.program;
    probe.restoreFrame(this.captureFrame());
    probe.phase = 'DECODE';
    probe.activeInstruction = nextInstr;
    probe.performExecute(nextInstr);

    let correctValue = 0;
    if (cp.target.kind === 'REG') {
      correctValue = probe.registers[cp.target.reg];
    } else if (cp.target.kind === 'OUT') {
      const lastOut = probe.output[probe.output.length - 1];
      correctValue = lastOut ? lastOut.value : 0;
    } else {
      correctValue = probe.flags[cp.target.flag] ? 1 : 0;
    }

    const candidates = new Set<number>([correctValue]);
    if (cp.target.kind === 'FLAG') {
      candidates.add(correctValue === 1 ? 0 : 1);
    } else {
      const offsets =
        Math.abs(correctValue) > 1000
          ? [1, -1, 32767, 0]
          : [1, -1, 2, -2, 10, -10, 0];
      for (const off of offsets) {
        if (candidates.size >= 4) break;
        const cand = wrapInt16(off === 32767 || off === 0 ? off : correctValue + off).value;
        candidates.add(cand);
      }
    }

    const options = Array.from(candidates).sort((a, b) => a - b);
    return {
      checkpointId: cp.id,
      line: nextInstr.line,
      instructionRaw: nextInstr.raw,
      target: cp.target,
      prompt: cp.prompt,
      explanation: cp.explanation,
      correctValue,
      options,
    };
  }

  /** Run synchronously until HALT, breakpoint, runtime error, or maxSteps */
  runUntilStop(): CpuSnapshot {
    while (!this.halted) {
      const res = this.runTick('INSTRUCTION');
      if (res.paused) break;
    }
    return this.getSnapshot();
  }

  getSnapshot(): CpuSnapshot {
    const pcLine =
      this.pc >= 0 && this.pc < this.program.instructions.length
        ? this.program.instructions[this.pc].line
        : null;
    const currentLine =
      this.activeInstruction && (this.phase === 'FETCH' || this.phase === 'DECODE' || this.phase === 'EXECUTE')
        ? this.activeInstruction.line
        : pcLine;

    return {
      registers: { ...this.registers },
      pc: this.pc,
      flags: { ...this.flags },
      ram: this.ram.slice(),
      phase: this.phase,
      halted: this.halted,
      haltReason: this.haltReason,
      pauseReason: this.pauseReason,
      runtimeError: this.runtimeError ? { ...this.runtimeError } : null,
      cycleCount: this.cycleCount,
      executedCount: this.executedCount,
      activeInstruction: this.activeInstruction,
      currentLine,
      pcLine,
      changedRegisters: this.changedRegisters.slice(),
      lastMemReadAddr: this.lastMemReadAddr,
      lastMemWriteAddr: this.lastMemWriteAddr,
      aluTrace: this.aluTrace ? { ...this.aluTrace } : null,
      output: this.output.map((o) => ({ ...o })),
      historyCount: this.history.length,
      breakpoints: this.getBreakpoints(),
      maxSteps: this.maxSteps,
      realtimeMode: this.realtimeMode,
    };
  }
}
