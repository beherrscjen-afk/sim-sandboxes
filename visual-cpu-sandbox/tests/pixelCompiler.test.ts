import { describe, expect, it } from 'vitest';
import {
  CpuEngine,
  VRAM_START,
  assemble,
  bytesToGrid,
  compilePixelFramesToAssembly,
  gridToBytes,
} from '../src/engine/index.ts';

describe('Pixel Studio to Assembly compiler', () => {
  it('converts 8x8 boolean grids to bytes and back identically', () => {
    const grid = Array.from({ length: 8 }, (_, r) =>
      Array.from({ length: 8 }, (__, c) => r === c || r + c === 7),
    );
    const bytes = gridToBytes(grid);
    expect(bytes).toEqual([0x81, 0x42, 0x24, 0x18, 0x18, 0x24, 0x42, 0x81]);
    expect(bytesToGrid(bytes)).toEqual(grid);
  });

  it('compiles 2-frame animation into valid ZH/EN assembly and plays frames cyclically on CpuEngine', () => {
    const frame1 = [0xff, 0x81, 0x81, 0x81, 0x81, 0x81, 0x81, 0xff];
    const frame2 = [0x00, 0x00, 0x3c, 0x3c, 0x3c, 0x3c, 0x00, 0x00];

    const compiled = compilePixelFramesToAssembly([frame1, frame2]);
    expect(compiled.frameCount).toBe(2);

    const zhAsm = assemble(compiled.sourceZh);
    const enAsm = assemble(compiled.sourceEn);
    expect(zhAsm.ok).toBe(true);
    expect(enAsm.ok).toBe(true);
    expect(zhAsm.instructions.map((i) => [i.line, i.opcode])).toEqual(
      enAsm.instructions.map((i) => [i.line, i.opcode]),
    );

    const cpu = new CpuEngine(compiled.sourceZh);
    cpu.setRealtimeMode(true);

    let sawFrame1 = false;
    let sawFrame2 = false;
    for (let i = 0; i < 250; i += 1) {
      cpu.stepInstruction();
      const vram = cpu.getSnapshot().ram.slice(VRAM_START, VRAM_START + 8);
      if (vram.every((b, idx) => b === frame1[idx])) sawFrame1 = true;
      if (vram.every((b, idx) => b === frame2[idx])) sawFrame2 = true;
    }

    expect(sawFrame1).toBe(true);
    expect(sawFrame2).toBe(true);
    expect(cpu.getSnapshot().output.map((o) => o.value).slice(0, 4)).toEqual([1, 2, 1, 2]);
  });
});
