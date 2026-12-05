import { createContext, useContext } from 'react';
import {
  AssemblerError,
  CpuPhase,
  CpuRuntimeError,
  HaltReason,
  Opcode,
  PauseReason,
  PresetCategory,
} from '../engine/index.ts';

export type Lang = 'zh' | 'en';

export function detectInitialLang(): Lang {
  if (typeof navigator !== 'undefined' && typeof navigator.language === 'string') {
    return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  }
  return 'en';
}

export interface I18nContextValue {
  lang: Lang;
  toggleLang: () => void;
}

export const I18nContext = createContext<I18nContextValue>({
  lang: 'en',
  toggleLang: () => {},
});

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

export const OPCODE_HELP: Record<
  Lang,
  Record<Opcode | '.DATA', { syntax: string; summary: string }>
> = {
  zh: {
    MOV: { syntax: 'MOV dst, src', summary: '将寄存器或 16 位立即数传送到目标寄存器（不改标志位）。' },
    LOAD: { syntax: 'LOAD dst, [addr]', summary: '从内存地址 [0..63] 或 [R+偏移] 读取 1 字节到寄存器。' },
    STORE: { syntax: 'STORE src, [addr]', summary: '将寄存器低 8 位写入内存（56..63 直接点亮 8×8 LED 屏）。' },
    ADD: { syntax: 'ADD dst, src', summary: 'dst = dst + src（16 位有符号整数运算，刷新 ZF/NF/OF）。' },
    SUB: { syntax: 'SUB dst, src', summary: 'dst = dst - src（16 位有符号整数运算，刷新 ZF/NF/OF）。' },
    MUL: { syntax: 'MUL dst, src', summary: 'dst = dst × src（16 位有符号乘法，刷新 ZF/NF/OF）。' },
    AND: { syntax: 'AND dst, src', summary: 'dst = dst & src（按位与掩码，刷新 ZF/NF，清零 OF）。' },
    OR: { syntax: 'OR dst, src', summary: 'dst = dst | src（按位或合成像素，刷新 ZF/NF，清零 OF）。' },
    XOR: { syntax: 'XOR dst, src', summary: 'dst = dst ^ src（按位异或翻转比特，刷新 ZF/NF，清零 OF）。' },
    SHL: { syntax: 'SHL dst, src', summary: 'dst = dst << src（逻辑左移，刷新 ZF/NF，清零 OF）。' },
    SHR: { syntax: 'SHR dst, src', summary: 'dst = dst >>> src（无符号逻辑右移，常用于 128 >> X 计算列掩码）。' },
    CMP: { syntax: 'CMP a, b', summary: '计算 a - b 并更新 ZF/NF/OF，不修改操作数本身。' },
    JMP: { syntax: 'JMP label', summary: '无条件跳转至目标标签或指令地址。' },
    JZ: { syntax: 'JZ label', summary: '当零标志 ZF = 1 时跳转至目标标签。' },
    JNZ: { syntax: 'JNZ label', summary: '当零标志 ZF = 0 时跳转至目标标签。' },
    JN: { syntax: 'JN label', summary: '当负标志 NF = 1（结果为负）时跳转至目标标签。' },
    OUT: { syntax: 'OUT src', summary: '将寄存器或立即数的当前整数值写入文本输出控制台。' },
    HALT: { syntax: 'HALT', summary: '停止 CPU 时钟并结束本次程序执行。' },
    '.DATA': { syntax: '.DATA addr, b0, ...', summary: '汇编指令：在加载时预置起始地址处的 RAM 字节数据。' },
  },
  en: {
    MOV: { syntax: 'MOV dst, src', summary: 'Copies register or signed int16 immediate into dst (preserves flags).' },
    LOAD: { syntax: 'LOAD dst, [addr]', summary: 'Reads 1 unsigned byte from RAM [0..63] or [R+off] into dst.' },
    STORE: { syntax: 'STORE src, [addr]', summary: 'Writes low byte of src to RAM (56..63 maps to 8×8 LED VRAM).' },
    ADD: { syntax: 'ADD dst, src', summary: 'dst = dst + src (16-bit signed wrap; updates ZF, NF, OF).' },
    SUB: { syntax: 'SUB dst, src', summary: 'dst = dst - src (16-bit signed wrap; updates ZF, NF, OF).' },
    MUL: { syntax: 'MUL dst, src', summary: 'dst = dst × src (16-bit signed wrap; updates ZF, NF, OF).' },
    AND: { syntax: 'AND dst, src', summary: 'dst = dst & src (bitwise AND bitmask; updates ZF/NF, clears OF).' },
    OR: { syntax: 'OR dst, src', summary: 'dst = dst | src (bitwise OR pixel composite; updates ZF/NF, clears OF).' },
    XOR: { syntax: 'XOR dst, src', summary: 'dst = dst ^ src (bitwise XOR bit toggle; updates ZF/NF, clears OF).' },
    SHL: { syntax: 'SHL dst, src', summary: 'dst = dst << src (logical shift left; updates ZF/NF, clears OF).' },
    SHR: { syntax: 'SHR dst, src', summary: 'dst = dst >>> src (logical shift right; e.g. 128 >> X pixel mask).' },
    CMP: { syntax: 'CMP a, b', summary: 'Computes a - b to update ZF/NF/OF without modifying operands.' },
    JMP: { syntax: 'JMP label', summary: 'Unconditional jump to target label or PC address.' },
    JZ: { syntax: 'JZ label', summary: 'Jump if Zero Flag ZF = 1.' },
    JNZ: { syntax: 'JNZ label', summary: 'Jump if Zero Flag ZF = 0.' },
    JN: { syntax: 'JN label', summary: 'Jump if Negative Flag NF = 1.' },
    OUT: { syntax: 'OUT src', summary: 'Appends register or immediate integer to text output buffer.' },
    HALT: { syntax: 'HALT', summary: 'Halts CPU clock and finishes program execution.' },
    '.DATA': { syntax: '.DATA addr, b0, ...', summary: 'Directive: preloads RAM bytes starting at addr before run.' },
  },
};

export const UI_TEXT = {
  zh: {
    docTitle: '迷你 CPU 与内存执行沙盒 // 硬件逻辑分析终端',
    brandTitle: 'MINI-CPU // 像素主机',
    presetLabel: '预设',
    customLabel: '自定义源码',
    pixelCustomLabel: '像素画板生成',
    categories: {
      animation: '视觉动画',
      game: '可玩游戏',
      algorithm: '经典算法',
    } as Record<PresetCategory, string>,
    realtimeOn: '实时运行',
    realtimeOff: '防死循环',
    realtimeTip: '切换实时无限循环运行模式（动画/小游戏建议开启，算法题建议关闭）',
    run: '运行',
    pause: '暂停',
    step: '单步',
    stepModeInstr: '指令',
    stepModeCycle: '微周期',
    stepModeTip: '切换步进粒度：指令（整条执行） / 微周期（取指→译码→执行）',
    stepBack: '回退',
    stepBackTip: '时间倒流：回退到上一步（保留历史快照）',
    reset: '重置',
    speedLabel: '倍速',
    quizBtn: '猜下一步',
    quizScorePrefix: '得分',
    editor: {
      title: '汇编源码 & 断点槽',
      assembleBtn: '编译加载',
      instrUnit: '条指令',
      bpTip: '点击行号设置/取消断点；悬停代码查看指令助记说明',
      hoverHintIdle: '将鼠标悬停在指令行上，或点击行号设置红色断点。',
      dirtyNotice: '源码已修改，点击「编译加载」生效',
      compiledOk: '编译就绪',
    },
    datapath: {
      title: 'CPU 数据通路 & 执行引擎',
      phaseLabels: {
        READY: '就绪',
        FETCH: '取指 FETCH',
        DECODE: '译码 DECODE',
        EXECUTE: '执行 EXECUTE',
        HALTED: '停机 HALTED',
      } as Record<CpuPhase, string>,
      stageFetch: '1. 取指 FETCH',
      stageDecode: '2. 译码 DECODE',
      stageExecute: '3. 执行 EXECUTE',
      cyclesLabel: '周期',
      stepsLabel: '指令',
      regsTitle: '16 位通用寄存器 & 程序计数器',
      flagsTitle: 'ALU 状态标志位',
      zfDesc: '零标志',
      nfDesc: '负标志',
      ofDesc: '溢出标志',
      aluTitle: 'ALU 运算与数据通路追踪',
      aluIdle: '等待取指译码（点击「单步」或「运行」观察数据流动）',
      branchTaken: '跳转成立',
      branchSkipped: '顺序执行',
      ledTitle: '8×8 LED 像素屏',
      modeMonitor: '运行监视',
      modeStudio: '像素画板',
      ledThemes: {
        emerald: '翡翠绿',
        cyan: '赛博青',
        amber: '琥珀橙',
        pink: '霓虹粉',
      },
      studio: {
        frameLabel: '帧',
        addFrame: '+帧',
        delFrame: '删帧',
        clear: '清空',
        invert: '反色',
        random: '随机',
        copyPrev: '复制上帧',
        compileRun: '编译为汇编并运行',
        hint: '左键点击或拖拽绘制/擦除像素格',
      },
      gamepad: {
        title: '硬件手柄 (0x37)',
        act: 'ACT',
        kbdHint: 'WASD / 方向键 / 空格',
        portPrefix: '端口',
      },
      outTitle: '文本输出缓冲区 (OUT)',
      outEmpty: '等待 OUT 指令输出...',
      statusLabel: {
        NONE: '等待执行',
        BREAKPOINT: '命中断点',
        CHALLENGE: '猜下一步暂停',
        USER: '手动暂停',
        HALTED: '已停机',
      } as Record<PauseReason, string>,
      haltReasons: {
        NONE: '',
        HALT_INSTR: '执行 HALT 正常停机',
        EOF: '到达指令流末尾',
        MAX_STEPS_EXCEEDED: '触发最大步数保护（防死循环熔断）',
        RUNTIME_ERROR: '运行时内存越界故障',
      } as Record<HaltReason, string>,
    },
    quiz: {
      badge: '猜下一步挑战',
      targetReg: '目标寄存器',
      targetOut: '控制台输出',
      targetFlag: '标志位',
      inputPlaceholder: '输入预测整数或点选下方选项',
      submitBtn: '提交答案',
      continueBtn: '继续执行',
      correctPrefix: '回答正确！',
      wrongPrefix: '回答偏差',
      expectedLabel: '正确答案',
    },
    ram: {
      title: 'RAM 内存矩阵 (64 字节)',
      hexBtn: '十六进制 HEX',
      decBtn: '十进制 DEC',
      legendRead: '最近读取',
      legendWrite: '最近写入',
      legendVram: 'LED 显存',
      legendPad: '手柄端口',
      vramRowTag: '显存',
      padCellTag: '手柄',
      inspectorAddr: '地址',
      inspectorVal: '数值',
      inspectorBin: '二进制',
      inspectorRegionVram: '8×8 LED 显存区',
      inspectorRegionPad: '硬件手柄端口 0x37',
      inspectorRegionRam: '通用 RAM 区',
    },
  },
  en: {
    docTitle: 'MINI-CPU // Logic Analyzer & Memory Sandbox',
    brandTitle: 'MINI-CPU // CONSOLE',
    presetLabel: 'Preset',
    customLabel: 'Custom Code',
    pixelCustomLabel: 'Pixel Studio Build',
    categories: {
      animation: 'Visual Animations',
      game: 'Playable Games',
      algorithm: 'Classic Algorithms',
    } as Record<PresetCategory, string>,
    realtimeOn: 'REALTIME',
    realtimeOff: 'GUARD ON',
    realtimeTip: 'Toggle unlimited realtime execution (for animations & interactive games)',
    run: 'Run',
    pause: 'Pause',
    step: 'Step',
    stepModeInstr: 'Instr',
    stepModeCycle: 'Cycle',
    stepModeTip: 'Toggle step granularity: Instr (full) vs Cycle (Fetch→Decode→Execute)',
    stepBack: 'Back',
    stepBackTip: 'Time-travel debugging: revert to exact previous snapshot',
    reset: 'Reset',
    speedLabel: 'Speed',
    quizBtn: 'Quiz Mode',
    quizScorePrefix: 'Score',
    editor: {
      title: 'ASSEMBLY EDITOR & BREAKPOINTS',
      assembleBtn: 'Assemble',
      instrUnit: 'instrs',
      bpTip: 'Click line numbers to toggle breakpoints; hover instructions for ISA help',
      hoverHintIdle: 'Hover an instruction line for ISA syntax, or click line numbers for breakpoints.',
      dirtyNotice: 'Edited — click Assemble to load',
      compiledOk: 'Ready',
    },
    datapath: {
      title: 'CPU DATAPATH & EXECUTION UNIT',
      phaseLabels: {
        READY: 'READY',
        FETCH: 'FETCH',
        DECODE: 'DECODE',
        EXECUTE: 'EXECUTE',
        HALTED: 'HALTED',
      } as Record<CpuPhase, string>,
      stageFetch: '1. FETCH',
      stageDecode: '2. DECODE',
      stageExecute: '3. EXECUTE',
      cyclesLabel: 'Cycles',
      stepsLabel: 'Instrs',
      regsTitle: '16-BIT REGISTERS & PC',
      flagsTitle: 'ALU FLAGS',
      zfDesc: 'Zero',
      nfDesc: 'Negative',
      ofDesc: 'Overflow',
      aluTitle: 'ALU & DATAPATH TRACE',
      aluIdle: 'Awaiting instruction fetch (click Step or Run to trace datapath).',
      branchTaken: 'BRANCH TAKEN',
      branchSkipped: 'FALLTHROUGH',
      ledTitle: '8×8 LED MATRIX',
      modeMonitor: 'Monitor',
      modeStudio: 'Pixel Studio',
      ledThemes: {
        emerald: 'Emerald',
        cyan: 'Cyber Cyan',
        amber: 'Amber',
        pink: 'Neon Pink',
      },
      studio: {
        frameLabel: 'F',
        addFrame: '+F',
        delFrame: '-F',
        clear: 'Clear',
        invert: 'Invert',
        random: 'Random',
        copyPrev: 'Copy Prev',
        compileRun: 'Compile & Run',
        hint: 'Click or drag on 8×8 grid to paint/erase pixels',
      },
      gamepad: {
        title: 'GAMEPAD (0x37)',
        act: 'ACT',
        kbdHint: 'WASD / Arrows / Space',
        portPrefix: 'Port',
      },
      outTitle: 'TEXT OUTPUT BUFFER (OUT)',
      outEmpty: 'Awaiting OUT instructions...',
      statusLabel: {
        NONE: 'STANDBY',
        BREAKPOINT: 'BREAKPOINT HIT',
        CHALLENGE: 'QUIZ PAUSE',
        USER: 'PAUSED',
        HALTED: 'HALTED',
      } as Record<PauseReason, string>,
      haltReasons: {
        NONE: '',
        HALT_INSTR: 'Halted by HALT instruction',
        EOF: 'Reached end of instruction stream',
        MAX_STEPS_EXCEEDED: 'Max step limit reached (infinite-loop guard)',
        RUNTIME_ERROR: 'Runtime memory fault',
      } as Record<HaltReason, string>,
    },
    quiz: {
      badge: 'NEXT-STEP QUIZ',
      targetReg: 'Target Register',
      targetOut: 'Console Output',
      targetFlag: 'Flag',
      inputPlaceholder: 'Enter integer or pick option',
      submitBtn: 'Submit',
      continueBtn: 'Continue',
      correctPrefix: 'Correct!',
      wrongPrefix: 'Not quite',
      expectedLabel: 'Expected',
    },
    ram: {
      title: 'RAM MEMORY GRID (64 BYTES)',
      hexBtn: 'HEX',
      decBtn: 'DEC',
      legendRead: 'Read',
      legendWrite: 'Write',
      legendVram: 'LED VRAM',
      legendPad: 'Gamepad',
      vramRowTag: 'VRAM',
      padCellTag: 'PAD',
      inspectorAddr: 'Addr',
      inspectorVal: 'Value',
      inspectorBin: 'Binary',
      inspectorRegionVram: 'LED VRAM Region',
      inspectorRegionPad: 'Gamepad Port 0x37',
      inspectorRegionRam: 'General RAM',
    },
  },
} as const;

export function localizeAssemblerError(err: AssemblerError, lang: Lang): string {
  if (lang === 'en') return err.message;
  const line = `第 ${err.line} 行`;
  const tok = err.token ? `「${err.token}」` : '';
  switch (err.code) {
    case 'UNKNOWN_OPCODE':
      return `${line}：未知指令 ${tok}。`;
    case 'INVALID_OPERAND_COUNT':
      return `${line}：指令 ${tok} 操作数个数错误（应为 ${err.expected ?? '?'} 个）。`;
    case 'INVALID_REGISTER':
      return `${line}：无效寄存器 ${tok}（仅支持 R0–R3）。`;
    case 'INVALID_IMMEDIATE':
      return `${line}：无效操作数或超出 16 位整数范围 ${tok}。`;
    case 'INVALID_MEMORY_OPERAND':
      return `${line}：无效内存寻址 ${tok}（请使用 [0..63] 或 [R0..R3]）。`;
    case 'INVALID_LABEL':
      return `${line}：无效标签名称 ${tok}。`;
    case 'DUPLICATE_LABEL':
      return `${line}：重复定义的标签 ${tok}。`;
    case 'UNDEFINED_LABEL':
      return `${line}：未定义的跳转标签 ${tok}。`;
    case 'INVALID_DATA_DIRECTIVE':
      return `${line}：.DATA 数据指令格式错误 ${tok}。`;
    case 'MEMORY_OUT_OF_RANGE':
      return `${line}：内存地址 ${tok} 超出 64 字节范围 [0..63]。`;
    case 'SYNTAX_ERROR':
      return `${line}：语法格式错误 ${tok}。`;
    case 'EMPTY_PROGRAM':
      return '程序不包含任何可执行指令。';
  }
}

export function localizeRuntimeError(err: CpuRuntimeError, lang: Lang): string {
  if (lang === 'en') return err.message;
  return `第 ${err.line} 行运行时错误：访问内存地址 ${err.addr ?? '?'} 越界（合法范围 0..63）。`;
}
