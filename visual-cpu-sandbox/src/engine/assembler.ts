import {
  AssembledProgram,
  AssemblerError,
  CORE_OPCODES,
  DataEntry,
  INT16_MAX,
  INT16_MIN,
  Instruction,
  Opcode,
  Operand,
  RAM_SIZE,
  REGISTER_NAMES,
  RegisterName,
} from './types.ts';

const VALID_LABEL_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const OPCODE_SET = new Set<string>(CORE_OPCODES);
const REG_SET = new Set<string>(REGISTER_NAMES);

function stripComment(line: string): string {
  const semiIdx = line.indexOf(';');
  const slashIdx = line.indexOf('//');
  let cut = line.length;
  if (semiIdx !== -1 && semiIdx < cut) cut = semiIdx;
  if (slashIdx !== -1 && slashIdx < cut) cut = slashIdx;
  return line.slice(0, cut).trim();
}

function parseRegister(token: string): RegisterName | null {
  const upper = token.trim().toUpperCase();
  return REG_SET.has(upper) ? (upper as RegisterName) : null;
}

function parseIntLiteral(token: string): number | null {
  const s = token.trim();
  if (!s) return null;
  let sign = 1;
  let body = s;
  if (body.startsWith('-')) {
    sign = -1;
    body = body.slice(1);
  } else if (body.startsWith('+')) {
    body = body.slice(1);
  }
  if (!body) return null;

  let val: number;
  if (/^0x[0-9a-fA-F]+$/i.test(body)) {
    val = Number.parseInt(body.slice(2), 16) * sign;
  } else if (/^0b[01]+$/i.test(body)) {
    val = Number.parseInt(body.slice(2), 2) * sign;
  } else if (/^\d+$/.test(body)) {
    val = Number.parseInt(body, 10) * sign;
  } else {
    return null;
  }
  return Number.isSafeInteger(val) ? val : null;
}

function parseImmediate(token: string): number | null {
  const val = parseIntLiteral(token);
  if (val === null || val < INT16_MIN || val > INT16_MAX) return null;
  return val;
}

function parseMemoryOperand(token: string): Operand | null {
  const s = token.trim();
  const isBracketed = s.startsWith('[') && s.endsWith(']');
  const inner = isBracketed ? s.slice(1, -1).trim() : s;
  if (!inner) return null;

  // Direct numeric address: [56], [0x38], or bare 56
  const directAddr = parseIntLiteral(inner);
  if (directAddr !== null) {
    if (directAddr < 0 || directAddr >= RAM_SIZE) return null;
    return { kind: 'MEM_DIRECT', addr: directAddr };
  }

  // Register indirect: [R0], [R1+4], [R1 - 2] (brackets required for register indirect)
  if (!isBracketed) return null;

  const plusMinus = inner.match(/^([A-Za-z0-9_]+)\s*([+-])\s*(.+)$/);
  if (plusMinus) {
    const base = parseRegister(plusMinus[1]);
    const offsetRaw = parseIntLiteral(plusMinus[3]);
    if (!base || offsetRaw === null) return null;
    const offset = plusMinus[2] === '-' ? -offsetRaw : offsetRaw;
    if (offset < -RAM_SIZE || offset > RAM_SIZE) return null;
    return { kind: 'MEM_REG', base, offset };
  }

  const baseOnly = parseRegister(inner);
  if (baseOnly) {
    return { kind: 'MEM_REG', base: baseOnly, offset: 0 };
  }
  return null;
}

interface PendingInstruction {
  pc: number;
  line: number;
  raw: string;
  opcode: Opcode;
  rawOperands: string[];
}

export function assemble(source: string): AssembledProgram {
  const lines = source.split(/\r?\n/);
  const errors: AssemblerError[] = [];
  const labels: Record<string, number> = {};
  const initialMemory: DataEntry[] = [];
  const pending: PendingInstruction[] = [];
  const lineToPc: Record<number, number> = {};

  for (let i = 0; i < lines.length; i += 1) {
    const lineNum = i + 1;
    const rawLine = lines[i];
    let text = stripComment(rawLine);
    if (!text) continue;

    // Extract optional leading label (e.g. "loop:" or "loop: ADD R0, 1")
    while (true) {
      const colonIdx = text.indexOf(':');
      if (colonIdx === -1) break;
      const before = text.slice(0, colonIdx).trim();
      // Only treat as label if there is no whitespace inside `before`
      if (/\s/.test(before)) break;
      if (!VALID_LABEL_RE.test(before)) {
        errors.push({
          code: 'INVALID_LABEL',
          line: lineNum,
          token: before,
          message: `Line ${lineNum}: Invalid label name '${before}'.`,
        });
        text = '';
        break;
      }
      const key = before.toUpperCase();
      if (labels[key] !== undefined) {
        errors.push({
          code: 'DUPLICATE_LABEL',
          line: lineNum,
          token: before,
          message: `Line ${lineNum}: Duplicate label '${before}'.`,
        });
      } else {
        labels[key] = pending.length;
      }
      text = text.slice(colonIdx + 1).trim();
      if (!text) break;
    }

    if (!text) continue;

    // Split directive/opcode and operands
    const firstSpace = text.search(/\s/);
    const headRaw = firstSpace === -1 ? text : text.slice(0, firstSpace);
    const restRaw = firstSpace === -1 ? '' : text.slice(firstSpace + 1).trim();
    const headUpper = headRaw.toUpperCase();

    // Support .DATA / DATA directive: ".DATA 32, 10, 20, 30"
    if (headUpper === '.DATA' || headUpper === 'DATA') {
      const tokens = restRaw
        .split(/[,\s]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      if (tokens.length < 2) {
        errors.push({
          code: 'INVALID_DATA_DIRECTIVE',
          line: lineNum,
          token: rawLine.trim(),
          message: `Line ${lineNum}: .DATA requires start address and at least one byte.`,
        });
        continue;
      }
      const startAddr = parseIntLiteral(tokens[0]);
      if (startAddr === null || startAddr < 0 || startAddr >= RAM_SIZE) {
        errors.push({
          code: 'MEMORY_OUT_OF_RANGE',
          line: lineNum,
          token: tokens[0],
          message: `Line ${lineNum}: .DATA address '${tokens[0]}' out of [0, ${RAM_SIZE - 1}].`,
        });
        continue;
      }
      for (let j = 1; j < tokens.length; j += 1) {
        const addr = startAddr + (j - 1);
        if (addr >= RAM_SIZE) {
          errors.push({
            code: 'MEMORY_OUT_OF_RANGE',
            line: lineNum,
            token: String(addr),
            message: `Line ${lineNum}: .DATA writes past RAM end (${RAM_SIZE - 1}).`,
          });
          break;
        }
        const byteVal = parseIntLiteral(tokens[j]);
        if (byteVal === null || byteVal < 0 || byteVal > 255) {
          errors.push({
            code: 'INVALID_DATA_DIRECTIVE',
            line: lineNum,
            token: tokens[j],
            message: `Line ${lineNum}: .DATA byte '${tokens[j]}' must be in [0, 255].`,
          });
          break;
        }
        initialMemory.push({ addr, value: byteVal });
      }
      continue;
    }

    if (!OPCODE_SET.has(headUpper)) {
      errors.push({
        code: 'UNKNOWN_OPCODE',
        line: lineNum,
        token: headRaw,
        message: `Line ${lineNum}: Unknown instruction '${headRaw}'.`,
      });
      continue;
    }

    const opcode = headUpper as Opcode;
    const rawOperands = restRaw
      ? restRaw
          .split(',')
          .map((t) => t.trim())
          .filter((t) => t.length > 0)
      : [];

    // Check for empty trailing comma syntax error like "MOV R0,"
    if (restRaw.endsWith(',') || restRaw.startsWith(',')) {
      errors.push({
        code: 'SYNTAX_ERROR',
        line: lineNum,
        token: rawLine.trim(),
        message: `Line ${lineNum}: Trailing or leading comma in operands.`,
      });
      continue;
    }

    const pc = pending.length;
    lineToPc[lineNum] = pc;
    pending.push({
      pc,
      line: lineNum,
      raw: text,
      opcode,
      rawOperands,
    });
  }

  // Pass 2: validate operand types & resolve labels
  const instructions: Instruction[] = [];

  for (const item of pending) {
    const { opcode, rawOperands, line, pc, raw } = item;
    const operands: Operand[] = [];
    let valid = true;

    const fail = (
      code: AssemblerError['code'],
      token: string | undefined,
      message: string,
      expected?: string,
    ) => {
      valid = false;
      errors.push({ code, line, token, expected, message });
    };

    const expectCount = (n: number) => {
      if (rawOperands.length !== n) {
        fail(
          'INVALID_OPERAND_COUNT',
          opcode,
          `Line ${line}: '${opcode}' expects ${n} operand(s), got ${rawOperands.length}.`,
          String(n),
        );
        return false;
      }
      return true;
    };

    switch (opcode) {
      case 'HALT': {
        expectCount(0);
        break;
      }
      case 'OUT': {
        if (expectCount(1)) {
          const reg = parseRegister(rawOperands[0]);
          if (reg) {
            operands.push({ kind: 'REG', reg });
          } else {
            const imm = parseImmediate(rawOperands[0]);
            if (imm !== null) {
              operands.push({ kind: 'IMM', value: imm });
            } else {
              fail(
                'INVALID_IMMEDIATE',
                rawOperands[0],
                `Line ${line}: '${rawOperands[0]}' is not a valid register or 16-bit integer.`,
              );
            }
          }
        }
        break;
      }
      case 'JMP':
      case 'JZ':
      case 'JNZ':
      case 'JN': {
        if (expectCount(1)) {
          const tok = rawOperands[0];
          const upper = tok.toUpperCase();
          if (labels[upper] !== undefined) {
            operands.push({ kind: 'LABEL', name: tok, targetPc: labels[upper] });
          } else {
            const pcImm = parseIntLiteral(tok);
            if (pcImm !== null && pcImm >= 0 && pcImm < pending.length) {
              operands.push({ kind: 'IMM', value: pcImm });
            } else if (VALID_LABEL_RE.test(tok)) {
              fail(
                'UNDEFINED_LABEL',
                tok,
                `Line ${line}: Undefined jump target label '${tok}'.`,
              );
            } else {
              fail(
                'INVALID_LABEL',
                tok,
                `Line ${line}: Invalid jump target '${tok}'.`,
              );
            }
          }
        }
        break;
      }
      case 'MOV':
      case 'ADD':
      case 'SUB':
      case 'MUL':
      case 'AND':
      case 'OR':
      case 'XOR':
      case 'SHL':
      case 'SHR': {
        if (expectCount(2)) {
          const dst = parseRegister(rawOperands[0]);
          if (!dst) {
            fail(
              'INVALID_REGISTER',
              rawOperands[0],
              `Line ${line}: Destination '${rawOperands[0]}' must be R0-R3.`,
            );
            break;
          }
          operands.push({ kind: 'REG', reg: dst });

          const srcReg = parseRegister(rawOperands[1]);
          if (srcReg) {
            operands.push({ kind: 'REG', reg: srcReg });
          } else {
            const imm = parseImmediate(rawOperands[1]);
            if (imm !== null) {
              operands.push({ kind: 'IMM', value: imm });
            } else {
              fail(
                'INVALID_IMMEDIATE',
                rawOperands[1],
                `Line ${line}: Second operand '${rawOperands[1]}' must be R0-R3 or int16 [-32768..32767].`,
              );
            }
          }
        }
        break;
      }
      case 'CMP': {
        if (expectCount(2)) {
          for (let k = 0; k < 2; k += 1) {
            const r = parseRegister(rawOperands[k]);
            if (r) {
              operands.push({ kind: 'REG', reg: r });
            } else {
              const imm = parseImmediate(rawOperands[k]);
              if (imm !== null) {
                operands.push({ kind: 'IMM', value: imm });
              } else {
                fail(
                  'INVALID_IMMEDIATE',
                  rawOperands[k],
                  `Line ${line}: Operand '${rawOperands[k]}' must be R0-R3 or int16.`,
                );
                break;
              }
            }
          }
        }
        break;
      }
      case 'LOAD': {
        if (expectCount(2)) {
          const dst = parseRegister(rawOperands[0]);
          if (!dst) {
            fail(
              'INVALID_REGISTER',
              rawOperands[0],
              `Line ${line}: LOAD destination '${rawOperands[0]}' must be R0-R3.`,
            );
            break;
          }
          const mem = parseMemoryOperand(rawOperands[1]);
          if (!mem) {
            fail(
              'INVALID_MEMORY_OPERAND',
              rawOperands[1],
              `Line ${line}: Invalid memory operand '${rawOperands[1]}' (use [0..63] or [R0..R3]).`,
            );
            break;
          }
          operands.push({ kind: 'REG', reg: dst }, mem);
        }
        break;
      }
      case 'STORE': {
        if (expectCount(2)) {
          // Support both `STORE R0, [56]` and `STORE [56], R0`
          const regFirst = parseRegister(rawOperands[0]);
          const regSecond = parseRegister(rawOperands[1]);

          if (regFirst) {
            const mem = parseMemoryOperand(rawOperands[1]);
            if (!mem) {
              fail(
                'INVALID_MEMORY_OPERAND',
                rawOperands[1],
                `Line ${line}: Invalid STORE target '${rawOperands[1]}'.`,
              );
              break;
            }
            operands.push({ kind: 'REG', reg: regFirst }, mem);
          } else if (regSecond) {
            const mem = parseMemoryOperand(rawOperands[0]);
            if (!mem) {
              fail(
                'INVALID_MEMORY_OPERAND',
                rawOperands[0],
                `Line ${line}: Invalid STORE target '${rawOperands[0]}'.`,
              );
              break;
            }
            operands.push({ kind: 'REG', reg: regSecond }, mem);
          } else {
            fail(
              'INVALID_REGISTER',
              rawOperands[0],
              `Line ${line}: STORE requires a source register R0-R3 and a memory address.`,
            );
          }
        }
        break;
      }
    }

    if (valid) {
      instructions.push({ pc, line, raw, opcode, operands });
    }
  }

  if (instructions.length === 0 && errors.length === 0) {
    errors.push({
      code: 'EMPTY_PROGRAM',
      line: 1,
      message: 'Program contains no executable instructions.',
    });
  }

  return {
    ok: errors.length === 0,
    instructions,
    labels,
    initialMemory,
    lineToPc,
    errors,
  };
}
