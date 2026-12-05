export type RegisterName = 'R0' | 'R1' | 'R2' | 'R3';
export const REGISTER_NAMES: readonly RegisterName[] = ['R0', 'R1', 'R2', 'R3'] as const;

export type Opcode =
  | 'MOV'
  | 'LOAD'
  | 'STORE'
  | 'ADD'
  | 'SUB'
  | 'MUL'
  | 'AND'
  | 'OR'
  | 'XOR'
  | 'SHL'
  | 'SHR'
  | 'CMP'
  | 'JMP'
  | 'JZ'
  | 'JNZ'
  | 'JN'
  | 'OUT'
  | 'HALT';

export const CORE_OPCODES: readonly Opcode[] = [
  'MOV',
  'LOAD',
  'STORE',
  'ADD',
  'SUB',
  'MUL',
  'AND',
  'OR',
  'XOR',
  'SHL',
  'SHR',
  'CMP',
  'JMP',
  'JZ',
  'JNZ',
  'JN',
  'OUT',
  'HALT',
] as const;

export type GamepadCode = 0 | 1 | 2 | 3 | 4 | 5;
export const GAMEPAD_PORT_ADDR = 55; // 0x37: 0=none, 1=up, 2=down, 3=left, 4=right, 5=action

export type CpuPhase = 'READY' | 'FETCH' | 'DECODE' | 'EXECUTE' | 'HALTED';
export type HaltReason =
  | 'NONE'
  | 'HALT_INSTR'
  | 'EOF'
  | 'MAX_STEPS_EXCEEDED'
  | 'RUNTIME_ERROR';
export type PauseReason = 'NONE' | 'BREAKPOINT' | 'CHALLENGE' | 'USER' | 'HALTED';

export const RAM_SIZE = 64;
export const VRAM_START = 56;
export const VRAM_SIZE = 8;
export const INT16_MIN = -32768;
export const INT16_MAX = 32767;
export const DEFAULT_MAX_STEPS = 2000;
export const MAX_HISTORY_SNAPSHOTS = 1000;
export const MAX_OUTPUT_ENTRIES = 256;

export type Operand =
  | { kind: 'REG'; reg: RegisterName }
  | { kind: 'IMM'; value: number }
  | { kind: 'MEM_DIRECT'; addr: number }
  | { kind: 'MEM_REG'; base: RegisterName; offset: number }
  | { kind: 'LABEL'; name: string; targetPc: number };

export interface Instruction {
  pc: number;
  line: number; // 1-based line number in source
  raw: string;
  opcode: Opcode;
  operands: readonly Operand[];
}

export type AssemblerErrorCode =
  | 'SYNTAX_ERROR'
  | 'UNKNOWN_OPCODE'
  | 'INVALID_OPERAND_COUNT'
  | 'INVALID_REGISTER'
  | 'INVALID_IMMEDIATE'
  | 'INVALID_MEMORY_OPERAND'
  | 'INVALID_LABEL'
  | 'DUPLICATE_LABEL'
  | 'UNDEFINED_LABEL'
  | 'INVALID_DATA_DIRECTIVE'
  | 'MEMORY_OUT_OF_RANGE'
  | 'EMPTY_PROGRAM';

export interface AssemblerError {
  code: AssemblerErrorCode;
  line: number;
  token?: string;
  expected?: string;
  message: string;
}

export interface DataEntry {
  addr: number;
  value: number; // 0..255 byte
}

export interface AssembledProgram {
  ok: boolean;
  instructions: readonly Instruction[];
  labels: Readonly<Record<string, number>>;
  initialMemory: readonly DataEntry[];
  lineToPc: Readonly<Record<number, number>>;
  errors: readonly AssemblerError[];
}

export interface CpuFlags {
  ZF: boolean;
  NF: boolean;
  OF: boolean;
}

export interface OutputEntry {
  seq: number;
  step: number;
  pc: number;
  line: number;
  value: number;
}

export interface AluTrace {
  op: Opcode;
  leftLabel: string;
  leftValue: number | null;
  rightLabel: string;
  rightValue: number | null;
  result: number | null;
  destLabel: string;
  branchTaken: boolean | null;
  flagsWritten: boolean;
}

export interface CpuRuntimeError {
  code: 'MEMORY_OUT_OF_BOUNDS' | 'INVALID_PC';
  line: number;
  addr?: number;
  message: string;
}

export interface CpuSnapshot {
  registers: Record<RegisterName, number>;
  pc: number;
  flags: CpuFlags;
  ram: readonly number[]; // length 64, each byte in [0, 255]
  phase: CpuPhase;
  halted: boolean;
  haltReason: HaltReason;
  pauseReason: PauseReason;
  runtimeError: CpuRuntimeError | null;
  cycleCount: number;
  executedCount: number;
  activeInstruction: Instruction | null;
  currentLine: number | null;
  pcLine: number | null;
  changedRegisters: readonly RegisterName[];
  lastMemReadAddr: number | null;
  lastMemWriteAddr: number | null;
  aluTrace: AluTrace | null;
  output: readonly OutputEntry[];
  historyCount: number;
  breakpoints: readonly number[];
  maxSteps: number;
  realtimeMode: boolean;
}

export type ChallengeTarget =
  | { kind: 'REG'; reg: RegisterName }
  | { kind: 'OUT' }
  | { kind: 'FLAG'; flag: keyof CpuFlags };

export interface ChallengeCheckpointDef {
  id: string;
  line: number; // 1-based line in preset source
  visitNumber: number; // e.g., 1 = first time PC visits this line, 2 = second time
  target: ChallengeTarget;
  prompt: { zh: string; en: string };
  explanation: { zh: string; en: string };
}

export interface ActiveChallenge {
  checkpointId: string;
  line: number;
  instructionRaw: string;
  target: ChallengeTarget;
  prompt: { zh: string; en: string };
  explanation: { zh: string; en: string };
  correctValue: number;
  options: readonly number[];
}

export type PresetCategory = 'animation' | 'game' | 'algorithm';

export interface PresetProgram {
  id: string;
  category: PresetCategory;
  realtime?: boolean;
  defaultSpeed?: number;
  name: { zh: string; en: string };
  description: { zh: string; en: string };
  sourceZh: string;
  sourceEn: string;
  checkpoints: readonly ChallengeCheckpointDef[];
}

export function wrapInt16(raw: number): {
  value: number;
  zf: boolean;
  nf: boolean;
  of: boolean;
} {
  if (!Number.isFinite(raw)) {
    throw new Error(`Non-finite ALU result: ${raw}`);
  }
  const int = Math.trunc(raw);
  const of = int < INT16_MIN || int > INT16_MAX;
  const masked = int & 0xffff;
  const value = masked >= 0x8000 ? masked - 0x10000 : masked;
  return {
    value,
    zf: value === 0,
    nf: value < 0,
    of,
  };
}

export function toUint8(raw: number): number {
  if (!Number.isFinite(raw)) {
    throw new Error(`Non-finite byte value: ${raw}`);
  }
  return ((Math.trunc(raw) % 256) + 256) % 256;
}
