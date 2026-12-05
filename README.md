# Visual Mini-CPU & Memory Sandbox (`visual-cpu-sandbox-ag`)

An interactive **mini pixel console & deterministic 16-bit CPU sandbox** built with **Vite + React + TypeScript**. Designed in a dark hardware logic-analyzer layout (`1440×900` single screen), it pairs an inspectable cycle-accurate CPU with an **interactive 8×8 Pixel Studio that compiles drawings into real looping assembly** and **playable assembly mini-games driven by a memory-mapped hardware gamepad port (`0x37`)**.

## Highlights

- **Interactive 8×8 Pixel Studio → Auto-Generated Assembly**
  - Switch the LED panel from **Monitor** to **Pixel Studio** to draw or erase across `1–4` animation frames by clicking or dragging directly on the 8×8 grid (with frame copy, invert, clear, randomize, and 4 LED color themes: Emerald, Cyber Cyan, Amber, Neon Pink).
  - Click **Compile & Run** to automatically compile your pixel frames into commented bilingual assembly (`.DATA` bitmaps + VRAM copy loop) via a pure compiler (`src/engine/pixelCompiler.ts`), load it into the editor, and watch the CPU animate your creation in real time.
- **Playable Assembly Mini-Games via Hardware Port `0x37`**
  - RAM byte `0x37` (decimal `55`) acts as a memory-mapped hardware gamepad register (`0=idle, 1=up, 2=down, 3=left, 4=right, 5=action`).
  - Use the built-in compact virtual D-pad + `ACT` button or your keyboard (`WASD` / Arrow Keys / `Space`) to play **[Game] Pixel Chomp Quest** or draw live in **[Tool] Gamepad Pixel Paint**, while observing real-time polling and acknowledgments inside the `8×8` RAM matrix.
- **11 Curated Presets Across 3 Categories**
  - **Visual Animations**: *Alien Dance (4-Frame)*, *Beating Heart (Pulse)*, *Bouncing Ball Physics*, *Cyber Rain (Bitwise FX)*, *8×8 LED Pixel Art*
  - **Playable Games**: *[Game] Pixel Chomp Quest*, *[Tool] Gamepad Pixel Paint*
  - **Classic Algorithms**: *Sum 1 to 10*, *Fibonacci Sequence*, *Max in Memory Array*, *Countdown & Branching*
- **Time-Travel Debugging, Quiz Mode & Bilingual UI (`中文 / EN`)**
  - Supports `FETCH → DECODE → EXECUTE` cycle stepping, full instruction stepping, bounded **Step Back** rollback, clickable line breakpoints, unlimited **Realtime** execution mode vs. infinite-loop **Guard** mode, interactive **Next-Step Quiz Mode**, and live `中文 / EN` switching without resetting CPU state.

## Architecture Overview

- `src/engine/` (**Zero React / DOM dependencies**, checked via `npm run typecheck:engine`):
  - `types.ts`: Signed 16-bit register & flag definitions (`R0`–`R3`, `PC`, `ZF`, `NF`, `OF`), 64-byte RAM map (`0x37` gamepad port, `0x38`–`0x3F` LED VRAM).
  - `assembler.ts`: Two-pass assembler supporting labels, `;` / `//` comments, `.DATA` preload directives, decimal/hex/binary literals, and line-numbered diagnostics.
  - `cpu.ts`: `CpuEngine` with `stepCycle()`, `stepInstruction()`, bounded `stepBack()`, breakpoints, realtime mode, and `setGamepadInput()`.
  - `pixelCompiler.ts`: Pure 1–4 frame `8×8` bitmap to bilingual looping assembly compiler.
  - `presets.ts`: 11 presets with matching-line Chinese and English comments plus Quiz checkpoints.
- `src/ui/`: Dark logic-analyzer terminal (`HeaderBar`, `CodeEditorPanel`, `DataPathPanel`, `RamGridPanel`, `useCpuStore`, `i18n`).

## Instruction Set Quick Reference

| Opcode | Syntax | Semantics | Flags Updated |
| --- | --- | --- | --- |
| `MOV` | `MOV dst, src` | Copy register or signed int16 immediate into `dst` | — |
| `LOAD` | `LOAD dst, [addr]` | Read byte (`0..255`) from `[0..63]` or `[R+off]` into `dst` | — |
| `STORE` | `STORE src, [addr]` | Write low byte of `src` to RAM (`56..63` updates LEDs) | — |
| `ADD` / `SUB` / `MUL` | `OP dst, src` | 16-bit signed arithmetic (`wrapInt16`) | `ZF`, `NF`, `OF` |
| `AND` / `OR` / `XOR` | `OP dst, src` | 16-bit bitwise logic (`OF` cleared) | `ZF`, `NF`, `OF=0` |
| `SHL` / `SHR` | `OP dst, src` | 16-bit logical left / right shift (`OF` cleared) | `ZF`, `NF`, `OF=0` |
| `CMP` | `CMP a, b` | Compute `a - b` without modifying operands | `ZF`, `NF`, `OF` |
| `JMP` / `JZ` / `JNZ` / `JN` | `OP label` | Unconditional / `ZF=1` / `ZF=0` / `NF=1` jump | — |
| `OUT` | `OUT src` | Append integer value to text output buffer | — |
| `HALT` | `HALT` | Stop CPU execution | — |
| `.DATA` | `.DATA addr, b0, ...` | Preload RAM bytes starting at `addr` on assemble | — |

## Quick Start & Verification

```bash
npm install
npm run dev
```

Verify engine isolation, full Vitest test suite, and relative-path static build (`base: './'` for GitHub Pages):

```bash
npm run typecheck:engine
npm test
npm run build
npm run preview
```
