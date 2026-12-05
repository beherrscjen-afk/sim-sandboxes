import { describe, expect, it } from 'vitest';
import { CpuEngine, VRAM_START, assemble } from '../src/engine/index.ts';

describe('Assembler & 16-bit CPU instruction semantics', () => {
  it('executes MOV, ADD, SUB, MUL, CMP, flags (ZF/NF/OF), and preserves flags on MOV/LOAD/STORE', () => {
    const src = `
      MOV R0, 32767
      ADD R0, 1         ; wraps to -32768, OF=1, NF=1, ZF=0
      MOV R1, R0        ; MOV must NOT clobber flags!
      JN neg_hit
      JMP fail
    neg_hit:
      MOV R2, 6
      MUL R2, 7         ; R2 = 42, ZF=0, NF=0, OF=0
      SUB R2, 42        ; R2 = 0, ZF=1, NF=0, OF=0
      JZ zero_hit
      JMP fail
    zero_hit:
      MOV R3, 5
      CMP R3, 10        ; 5 - 10 = -5 -> NF=1, ZF=0, OF=0 (R3 stays 5)
      OUT R3
      HALT
    fail:
      OUT -999
      HALT
    `;
    const cpu = new CpuEngine(src);
    expect(cpu.getProgram().ok).toBe(true);

    const snap = cpu.runUntilStop();
    expect(snap.halted).toBe(true);
    expect(snap.haltReason).toBe('HALT_INSTR');
    expect(snap.registers.R0).toBe(-32768);
    expect(snap.registers.R1).toBe(-32768);
    expect(snap.registers.R2).toBe(0);
    expect(snap.registers.R3).toBe(5);
    expect(snap.flags).toEqual({ ZF: false, NF: true, OF: false });
    expect(snap.output.map((o) => o.value)).toEqual([5]);
  });

  it('supports direct/indirect memory LOAD & STORE, VRAM writes, and bounds checks', () => {
    const src = `
      .DATA 10, 0x2A, 99
      LOAD R0, [10]
      MOV R1, 10
      LOAD R2, [R1+1]
      ADD R0, R2        ; 42 + 99 = 141
      STORE R0, [56]    ; direct VRAM write row 0
      MOV R3, 63
      STORE [R3], R2    ; alternate STORE [mem], reg syntax -> VRAM row 7
      OUT R0
      HALT
    `;
    const cpu = new CpuEngine(src);
    const snap = cpu.runUntilStop();
    expect(snap.halted).toBe(true);
    expect(snap.haltReason).toBe('HALT_INSTR');
    expect(snap.ram[VRAM_START]).toBe(141);
    expect(snap.ram[63]).toBe(99);
    expect(snap.output.map((o) => o.value)).toEqual([141]);

    // Out-of-bounds memory access halts cleanly with RUNTIME_ERROR
    const oobCpu = new CpuEngine(`
      MOV R0, 70
      LOAD R1, [R0]
      HALT
    `);
    const oobSnap = oobCpu.runUntilStop();
    expect(oobSnap.halted).toBe(true);
    expect(oobSnap.haltReason).toBe('RUNTIME_ERROR');
    expect(oobSnap.runtimeError?.code).toBe('MEMORY_OUT_OF_BOUNDS');
    expect(oobSnap.runtimeError?.addr).toBe(70);
  });

  it('reports precise line-numbered syntax and label errors in assembler', () => {
    const bad = assemble(`
      MOV R0, 1
      MVO R1, 2
      ADD R9, 1
      JMP missing_lbl
      .DATA 63, 1, 2
    `);
    expect(bad.ok).toBe(false);
    expect(bad.errors.some((e) => e.line === 3 && e.code === 'UNKNOWN_OPCODE')).toBe(true);
    expect(bad.errors.some((e) => e.line === 4 && e.code === 'INVALID_REGISTER')).toBe(true);
    expect(bad.errors.some((e) => e.line === 5 && e.code === 'UNDEFINED_LABEL')).toBe(true);
    expect(bad.errors.some((e) => e.line === 6 && e.code === 'MEMORY_OUT_OF_RANGE')).toBe(true);

    expect(assemble('   ; comment only').errors[0].code).toBe('EMPTY_PROGRAM');
  });

  it('pauses on breakpoints, trips infinite-loop fuse, and supports exact FETCH/DECODE/EXECUTE & Step Back', () => {
    const src = `MOV R0, 3
loop:
STORE R0, [56]
SUB R0, 1
JNZ loop
HALT`;
    const cpu = new CpuEngine(src);

    // 1. Micro-phase stepping: FETCH -> DECODE -> EXECUTE and exact 100% rollback
    const s0 = cpu.getSnapshot();
    const sFetch = cpu.stepCycle();
    expect(sFetch.phase).toBe('FETCH');
    const sDecode = cpu.stepCycle();
    expect(sDecode.phase).toBe('DECODE');
    expect(sDecode.aluTrace?.op).toBe('MOV');
    const sExec = cpu.stepCycle();
    expect(sExec.phase).toBe('EXECUTE');
    expect(sExec.registers.R0).toBe(3);

    expect(cpu.stepBack()).toEqual({ ...sDecode, historyCount: 2 });
    expect(cpu.stepBack()).toEqual({ ...sFetch, historyCount: 1 });
    expect(cpu.stepBack()).toEqual({ ...s0, historyCount: 0 });

    // 2. Instruction-level forward & backward 100% state restoration
    const trace: ReturnType<typeof cpu.getSnapshot>[] = [cpu.getSnapshot()];
    for (let i = 0; i < 6; i += 1) {
      trace.push(cpu.stepInstruction());
    }
    for (let i = 5; i >= 0; i -= 1) {
      const rolled = cpu.stepBack();
      expect(rolled).toEqual(trace[i]);
    }

    // 3. Breakpoint hit test
    cpu.reset();
    cpu.setBreakpoints([4]); // line 4: SUB R0, 1
    const r1 = cpu.runUntilStop();
    expect(r1.pauseReason).toBe('BREAKPOINT');
    expect(r1.halted).toBe(false);
    expect(r1.pcLine).toBe(4);
    expect(r1.ram[56]).toBe(3);

    // Stepping past breakpoint advances cleanly
    const afterStep = cpu.stepInstruction();
    expect(afterStep.registers.R0).toBe(2);

    // 4. Infinite-loop maxSteps protection
    const infCpu = new CpuEngine('loop:\nADD R0, 1\nJMP loop', 50);
    const infSnap = infCpu.runUntilStop();
    expect(infSnap.halted).toBe(true);
    expect(infSnap.haltReason).toBe('MAX_STEPS_EXCEEDED');
    expect(infSnap.executedCount).toBe(50);
  });

  it('executes AND, OR, XOR, SHL, SHR with exact flags, 0x37 gamepad port, realtimeMode, and stepBack', () => {
    const src = `
      MOV R0, 0b10101010
      AND R0, 0x0F        ; 0x0A = 10
      OR  R0, 0x30        ; 0x3A = 58
      XOR R0, 0x0F        ; 0x35 = 53
      MOV R1, 1
      SHL R1, 7           ; 128
      SHR R1, 3           ; 16
      MOV R2, -32768      ; 0x8000 (bit 15 set)
      SHR R2, 1           ; logical unsigned shift -> 0x4000 = 16384
      LOAD R3, [55]       ; read gamepad port 0x37
      OUT R0
      OUT R1
      OUT R2
      OUT R3
      HALT
    `;
    const cpu = new CpuEngine(src);
    expect(cpu.getProgram().ok).toBe(true);
    cpu.setGamepadInput(4); // Right button
    expect(cpu.getGamepadInput()).toBe(4);

    // Step forward through bitwise ops, then roll back cleanly
    const sBefore = cpu.getSnapshot();
    const s1 = cpu.stepInstruction(); // MOV R0
    const s2 = cpu.stepInstruction(); // AND
    expect(s2.registers.R0).toBe(10);
    expect(s2.flags.OF).toBe(false);
    expect(cpu.stepBack()).toEqual({ ...s1, historyCount: 1 });
    expect(cpu.stepBack()).toEqual({ ...sBefore, historyCount: 0 });

    const finalSnap = cpu.runUntilStop();
    expect(finalSnap.halted).toBe(true);
    expect(finalSnap.output.map((o) => o.value)).toEqual([53, 16, 16384, 4]);

    // Realtime mode runs past default maxSteps without tripping MAX_STEPS_EXCEEDED
    const rtCpu = new CpuEngine('loop:\nADD R0, 1\nJMP loop', 50);
    rtCpu.setRealtimeMode(true);
    for (let i = 0; i < 120; i += 1) {
      rtCpu.stepInstruction();
    }
    const rtSnap = rtCpu.getSnapshot();
    expect(rtSnap.halted).toBe(false);
    expect(rtSnap.executedCount).toBe(120);
    expect(rtSnap.realtimeMode).toBe(true);
  });
});
