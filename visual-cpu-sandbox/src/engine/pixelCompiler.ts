import { toUint8 } from './types.ts';

export interface CompiledPixelProgram {
  sourceZh: string;
  sourceEn: string;
  frameCount: number;
}

function fmtHexByte(val: number): string {
  return `0x${toUint8(val).toString(16).toUpperCase().padStart(2, '0')}`;
}

export function gridToBytes(grid: readonly (readonly boolean[])[]): number[] {
  const bytes: number[] = [];
  for (let row = 0; row < 8; row += 1) {
    let b = 0;
    const rowData = grid[row] ?? [];
    for (let col = 0; col < 8; col += 1) {
      if (rowData[col]) {
        b |= 1 << (7 - col);
      }
    }
    bytes.push(b);
  }
  return bytes;
}

export function bytesToGrid(bytes: readonly number[]): boolean[][] {
  const grid: boolean[][] = [];
  for (let row = 0; row < 8; row += 1) {
    const b = toUint8(bytes[row] ?? 0);
    const cols: boolean[] = [];
    for (let col = 0; col < 8; col += 1) {
      cols.push(((b >> (7 - col)) & 1) === 1);
    }
    grid.push(cols);
  }
  return grid;
}

/**
 * Pure compiler: turns 1..4 8x8 pixel frames (8 bytes per frame) into valid,
 * bilingual assembly code with matching line numbers for loop playback.
 */
export function compilePixelFramesToAssembly(
  frames: readonly (readonly number[])[],
): CompiledPixelProgram {
  const sanitized = (frames.length > 0 ? frames : [[0, 0, 0, 0, 0, 0, 0, 0]]).slice(0, 4);
  const frameCount = sanitized.length;
  const endOffset = frameCount * 8;

  const dataLinesZh: string[] = [];
  const dataLinesEn: string[] = [];

  for (let f = 0; f < frameCount; f += 1) {
    const addr = f * 8;
    const bytes: string[] = [];
    for (let r = 0; r < 8; r += 1) {
      bytes.push(fmtHexByte(sanitized[f][r] ?? 0));
    }
    const hexList = bytes.join(', ');
    dataLinesZh.push(`.DATA ${addr}, ${hexList} ; 第 ${f + 1} 帧位图数据`);
    dataLinesEn.push(`.DATA ${addr}, ${hexList} ; Frame ${f + 1} bitmap`);
  }

  const sourceZh = [
    `; 像素画板自动编译动画 (${frameCount} 帧循环播放)`,
    ...dataLinesZh,
    'anim_start:',
    'MOV R0, 0           ; 源帧字节指针 (0..' + (endOffset - 1) + ')',
    'MOV R3, 1           ; 当前帧号 (1..' + frameCount + ')',
    'frame_loop:',
    'MOV R1, 56          ; 显存起始地址 VRAM = 0x38',
    'row_loop:',
    'LOAD R2, [R0]       ; 读取当前帧 1 行像素',
    'STORE R2, [R1]      ; 写入显存点亮 8x8 LED',
    'ADD R0, 1           ; 源地址 +1',
    'ADD R1, 1           ; 显存地址 +1',
    'CMP R1, 64          ; 8 行全部刷完？',
    'JNZ row_loop        ; 未完继续下一行',
    'OUT R3              ; 输出当前播放帧号',
    'ADD R3, 1           ; 帧号 +1',
    `CMP R0, ${endOffset}          ; ${frameCount} 帧全部播完？`,
    'JNZ frame_loop      ; 未完播放下一帧',
    'JMP anim_start      ; 回到第 1 帧无限循环',
  ].join('\n');

  const sourceEn = [
    `; Auto-compiled Pixel Studio animation (${frameCount} frame loop)`,
    ...dataLinesEn,
    'anim_start:',
    'MOV R0, 0           ; Source frame byte pointer (0..' + (endOffset - 1) + ')',
    'MOV R3, 1           ; Current frame index (1..' + frameCount + ')',
    'frame_loop:',
    'MOV R1, 56          ; LED VRAM start 0x38',
    'row_loop:',
    'LOAD R2, [R0]       ; Load 1 bitmap row from RAM',
    'STORE R2, [R1]      ; Write row into 8x8 LED VRAM',
    'ADD R0, 1           ; Advance source pointer',
    'ADD R1, 1           ; Advance VRAM pointer',
    'CMP R1, 64          ; Copied all 8 rows?',
    'JNZ row_loop        ; Continue copying rows',
    'OUT R3              ; Output rendered frame index',
    'ADD R3, 1           ; Increment frame index',
    `CMP R0, ${endOffset}          ; Finished all ${frameCount} frame(s)?`,
    'JNZ frame_loop      ; Render next frame',
    'JMP anim_start      ; Loop back to frame 1',
  ].join('\n');

  return { sourceZh, sourceEn, frameCount };
}
