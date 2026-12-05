# Visual CPU Sandbox

This is a small, invented 16-bit computer for watching code change registers and memory one step at a time. The assembler, CPU and bitmap compiler are plain TypeScript. React draws the register and memory views from CPU snapshots.

## Run it

```sh
npm ci
npm run dev
```

Load one of the presets or write a short assembly program. Cycle Step walks through fetch, decode and execute, while Instruction Step completes the current instruction. Breakpoints stop execution at a source line. Step Back restores a recent snapshot, so its reach is limited by the history buffer. The guard stops runs that exceed the instruction budget. Realtime mode leaves the guard off for programs that are meant to loop.

The four registers hold signed 16-bit values. RAM holds 64 bytes, with a gamepad input register at `0x37` and eight bytes for the 8×8 display at `0x38`–`0x3f`. Try the game or paint preset to see assembly read the gamepad byte. Pixel Studio takes up to four hand-drawn frames and generates a bitmap table and a display loop that you can inspect or edit.

The Chinese and English interface can be switched during a run. The built-in programs have comments in both languages.

## Checks

```sh
npm run typecheck:engine
npm test
npm run build
npm run preview
```

The tests cover CPU state transitions and flags, assembler diagnostics, undo, presets and generated pixel animation. Vite uses relative asset paths so the build can sit under a site subdirectory.
