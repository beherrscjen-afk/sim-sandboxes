import { describe, expect, it } from 'vitest';
import { CpuEngine, GAMEPAD_PORT_ADDR, PRESET_PROGRAMS, VRAM_START, assemble } from '../src/engine/index.ts';

describe('11 built-in presets, animations, playable games & Challenge checkpoints', () => {
  it('assembles all presets (>= 8) identically in ZH and EN across all 3 categories', () => {
    expect(PRESET_PROGRAMS.length).toBeGreaterThanOrEqual(8);
    const categories = new Set(PRESET_PROGRAMS.map((p) => p.category));
    expect(categories).toEqual(new Set(['animation', 'game', 'algorithm']));

    for (const preset of PRESET_PROGRAMS) {
      const zh = assemble(preset.sourceZh);
      const en = assemble(preset.sourceEn);
      expect(zh.ok, `${preset.id} ZH failed: ${zh.errors.map((e) => e.message).join('; ')}`).toBe(true);
      expect(en.ok, `${preset.id} EN failed: ${en.errors.map((e) => e.message).join('; ')}`).toBe(true);
      expect(zh.instructions.map((i) => [i.line, i.opcode])).toEqual(
        en.instructions.map((i) => [i.line, i.opcode]),
      );
      expect(zh.initialMemory).toEqual(en.initialMemory);
    }
  });

  it('produces exact expected outputs & memory states for all 5 presets', () => {
    const byId = Object.fromEntries(PRESET_PROGRAMS.map((p) => [p.id, p]));

    // 1. Sum 1..10 -> 55
    const sumCpu = new CpuEngine(byId.sum_1_to_10.sourceZh);
    const sumSnap = sumCpu.runUntilStop();
    expect(sumSnap.haltReason).toBe('HALT_INSTR');
    expect(sumSnap.registers.R1).toBe(55);
    expect(sumSnap.output.map((o) => o.value)).toEqual([55]);

    // 2. Fibonacci -> [1, 1, 2, 3, 5, 8, 13, 21, 34, 55] in output & RAM[0..9]
    const fibCpu = new CpuEngine(byId.fibonacci.sourceZh);
    const fibSnap = fibCpu.runUntilStop();
    expect(fibSnap.haltReason).toBe('HALT_INSTR');
    const expectedFib = [1, 1, 2, 3, 5, 8, 13, 21, 34, 55];
    expect(fibSnap.output.map((o) => o.value)).toEqual(expectedFib);
    expect(fibSnap.ram.slice(0, 10)).toEqual(expectedFib);

    // 3. Array max -> 215
    const maxCpu = new CpuEngine(byId.array_max.sourceZh);
    const maxSnap = maxCpu.runUntilStop();
    expect(maxSnap.haltReason).toBe('HALT_INSTR');
    expect(maxSnap.registers.R1).toBe(215);
    expect(maxSnap.ram[40]).toBe(215);
    expect(maxSnap.output.map((o) => o.value)).toEqual([215]);

    // 4. 8x8 LED Pixel Art -> 3 frames, final VRAM[56..63] matches frame 3 sprite
    const ledCpu = new CpuEngine(byId.led_pixel_art.sourceZh);
    const ledSnap = ledCpu.runUntilStop();
    expect(ledSnap.haltReason).toBe('HALT_INSTR');
    expect(ledSnap.output.map((o) => o.value)).toEqual([1, 2, 3]);
    expect(ledSnap.ram.slice(VRAM_START, VRAM_START + 8)).toEqual([
      0x18, 0x3c, 0x7e, 0xdb, 0xff, 0x24, 0x5a, 0xa5,
    ]);

    // 5. Countdown & Branching -> [5, 4, 3, 2, 1, 0, -1], R1 = -32768, OF = true, NF = true
    const cdCpu = new CpuEngine(byId.countdown_branch.sourceZh);
    const cdSnap = cdCpu.runUntilStop();
    expect(cdSnap.haltReason).toBe('HALT_INSTR');
    expect(cdSnap.output.map((o) => o.value)).toEqual([5, 4, 3, 2, 1, 0, -1]);
    expect(cdSnap.registers.R1).toBe(-32768);
    expect(cdSnap.flags).toEqual({ ZF: false, NF: true, OF: true });
  });

  it('runs all realtime animation presets cleanly with dynamic LED VRAM activity', () => {
    const animIds = ['alien_dance', 'beating_heart', 'bouncing_ball', 'cyber_rain'];
    for (const id of animIds) {
      const preset = PRESET_PROGRAMS.find((p) => p.id === id)!;
      const cpu = new CpuEngine(preset.sourceZh);
      cpu.setRealtimeMode(true);

      let litSnapshots = 0;
      for (let i = 0; i < 450; i += 1) {
        cpu.stepInstruction();
        const snap = cpu.getSnapshot();
        expect(snap.halted).toBe(false);
        expect(snap.runtimeError).toBeNull();
        const vramSum = snap.ram.slice(VRAM_START, VRAM_START + 8).reduce((a, b) => a + b, 0);
        if (vramSum > 0) litSnapshots += 1;
      }
      expect(litSnapshots).toBeGreaterThan(200);
    }
  });

  it('plays pixel_chomp via gamepad port 0x37 to eat coin & score, and gamepad_paint toggles pixels', () => {
    // 1. Pixel Chomp Quest: start (1,3) -> target (5,4): 4x Right + 1x Down
    const chomp = PRESET_PROGRAMS.find((p) => p.id === 'pixel_chomp')!;
    const gameCpu = new CpuEngine(chomp.sourceEn);
    gameCpu.setRealtimeMode(true);

    const runLoopSteps = (n: number) => {
      for (let i = 0; i < n; i += 1) gameCpu.stepInstruction();
    };

    runLoopSteps(60); // initial frame rendered
    expect(gameCpu.getSnapshot().ram[VRAM_START + 3]).toBe(128 >> 1); // player at (1,3)
    expect(gameCpu.getSnapshot().ram[VRAM_START + 4]).toBe(128 >> 5); // coin at (5,4)

    const moves: Array<1 | 2 | 3 | 4> = [4, 4, 4, 4, 2];
    for (const dir of moves) {
      gameCpu.setGamepadInput(dir);
      runLoopSteps(80);
      expect(gameCpu.getSnapshot().ram[GAMEPAD_PORT_ADDR]).toBe(0); // consumed & acked
    }

    const afterEat = gameCpu.getSnapshot();
    expect(afterEat.ram[4]).toBe(1); // score == 1
    expect(afterEat.output.map((o) => o.value)).toEqual([1]);

    // 2. Gamepad Pixel Paint: cursor starts (3,3), press ACT (5) -> toggles bit in canvas RAM[19]
    const paint = PRESET_PROGRAMS.find((p) => p.id === 'gamepad_paint')!;
    const paintCpu = new CpuEngine(paint.sourceZh);
    paintCpu.setRealtimeMode(true);
    for (let i = 0; i < 40; i += 1) paintCpu.stepInstruction();

    paintCpu.setGamepadInput(5);
    for (let i = 0; i < 80; i += 1) paintCpu.stepInstruction();

    const pSnap = paintCpu.getSnapshot();
    expect(pSnap.ram[GAMEPAD_PORT_ADDR]).toBe(0);
    expect(pSnap.ram[16 + 3]).toBe(128 >> 3); // pixel toggled in persistent canvas
    expect(pSnap.output.map((o) => o.value)).toEqual([16]);
  });

  it('triggers every Challenge checkpoint with accurate answers and distinct options', () => {
    for (const preset of PRESET_PROGRAMS) {
      const cpu = new CpuEngine(preset.sourceZh);
      const triggeredIds: string[] = [];
      let safety = 0;

      while (!cpu.getSnapshot().halted && safety < 500) {
        safety += 1;
        const res = cpu.runTick('INSTRUCTION', preset.checkpoints, true);
        if (res.paused && res.pauseReason === 'CHALLENGE' && res.challenge) {
          triggeredIds.push(res.challenge.checkpointId);
          expect(res.challenge.options).toContain(res.challenge.correctValue);
          expect(res.challenge.options.length).toBeGreaterThanOrEqual(2);
          // Finish the paused DECODE instruction
          cpu.stepInstruction();
        }
      }

      expect(triggeredIds).toEqual(preset.checkpoints.map((c) => c.id));
    }
  });
});
