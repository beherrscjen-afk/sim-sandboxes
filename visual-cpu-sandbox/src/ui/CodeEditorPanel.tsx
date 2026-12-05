import { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, PlaySquare } from 'lucide-react';
import { CORE_OPCODES, Opcode, getPresetById } from '../engine/index.ts';
import { OPCODE_HELP, UI_TEXT, localizeAssemblerError, useI18n } from './i18n.ts';
import { getCpuStore, useCpuStore } from './useCpuStore.ts';

function extractOpcodeToken(lineText: string): Opcode | '.DATA' | null {
  const clean = lineText.split(';')[0].split('//')[0].trim();
  if (!clean) return null;
  const colon = clean.indexOf(':');
  const afterLabel =
    colon !== -1 && !/\s/.test(clean.slice(0, colon))
      ? clean.slice(colon + 1).trim()
      : clean;
  if (!afterLabel) return null;
  const tok = afterLabel.split(/\s+/)[0].toUpperCase();
  if (tok === '.DATA' || tok === 'DATA') return '.DATA';
  if ((CORE_OPCODES as readonly string[]).includes(tok)) return tok as Opcode;
  return null;
}

export function CodeEditorPanel() {
  const store = getCpuStore();
  const source = useCpuStore((s) => s.source);
  const dirtySource = useCpuStore((s) => s.dirtySource);
  const customEdited = useCpuStore((s) => s.customEdited);
  const isPixelBuild = useCpuStore((s) => s.isPixelBuild);
  const presetId = useCpuStore((s) => s.presetId);
  const program = useCpuStore((s) => s.program);
  const cpu = useCpuStore((s) => s.cpu);

  const { lang } = useI18n();
  const t = UI_TEXT[lang].editor;
  const preset = getPresetById(presetId);

  const [hoverLine, setHoverLine] = useState<number | null>(null);

  const lines = useMemo(() => source.split(/\r?\n/), [source]);
  const bpSet = useMemo(() => new Set(cpu.breakpoints), [cpu.breakpoints]);
  const errorByLine = useMemo(() => {
    const map = new Map<number, string>();
    for (const err of program.errors) {
      if (!map.has(err.line)) {
        map.set(err.line, localizeAssemblerError(err, lang));
      }
    }
    return map;
  }, [program.errors, lang]);

  const inspectedLineNum = hoverLine ?? cpu.pcLine ?? cpu.currentLine ?? 1;
  const inspectedOpcode = extractOpcodeToken(lines[inspectedLineNum - 1] ?? '');
  const isaHelp = inspectedOpcode ? OPCODE_HELP[lang][inspectedOpcode] : null;

  const activeRowClass =
    cpu.pauseReason === 'BREAKPOINT'
      ? 'code-line-bp-hit'
      : cpu.phase === 'FETCH'
        ? 'code-line-fetch'
        : cpu.phase === 'DECODE'
          ? 'code-line-decode'
          : cpu.phase === 'EXECUTE'
            ? 'code-line-exec'
            : 'code-line-pc';

  const handleTextareaCursor = (el: HTMLTextAreaElement) => {
    const pos = el.selectionStart ?? 0;
    const lineNum = el.value.slice(0, pos).split(/\r?\n/).length;
    setHoverLine(lineNum);
  };

  return (
    <section className="panel" data-testid="code-editor-panel">
      <div className="panel-header">
        <span className="panel-title">{t.title}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className="muted tabular" style={{ fontSize: 10 }}>
            {program.instructions.length} {t.instrUnit}
          </span>
          <button
            type="button"
            data-testid="assemble-btn"
            className={`btn ${dirtySource ? 'btn-amber' : 'btn-cyan'}`}
            onClick={() => store.assembleAndLoad()}
          >
            <PlaySquare size={11} />
            <span>{t.assembleBtn}</span>
          </button>
        </div>
      </div>

      <div className="preset-desc-bar">
        <span>{customEdited || isPixelBuild ? t.bpTip : preset.description[lang]}</span>
        <span className={`pill ${dirtySource ? 'pill-amber' : program.ok ? 'pill-emerald' : 'pill-crimson'}`}>
          {dirtySource ? t.dirtyNotice : program.ok ? t.compiledOk : `ERR (${program.errors.length})`}
        </span>
      </div>

      <div className="editor-scroll-wrap">
        <div className="gutter-col tabular">
          {lines.map((_, idx) => {
            const lineNum = idx + 1;
            const hasBp = bpSet.has(lineNum);
            const isPc = cpu.pcLine === lineNum;
            const hasErr = errorByLine.has(lineNum);
            return (
              <button
                key={lineNum}
                type="button"
                data-testid={`gutter-line-${lineNum}`}
                className={`gutter-btn ${hasBp ? 'has-bp' : ''} ${isPc ? 'is-pc' : ''} ${hasErr ? 'has-err' : ''}`}
                onClick={() => store.toggleBreakpoint(lineNum)}
                onMouseEnter={() => setHoverLine(lineNum)}
                title={t.bpTip}
              >
                <span className="bp-dot">{hasBp ? '●' : ''}</span>
                <span className="line-num">{String(lineNum).padStart(2, '0')}</span>
                <span className="pc-arrow">{isPc ? '▶' : ''}</span>
              </button>
            );
          })}
        </div>

        <div className="code-pane" style={{ minHeight: `${Math.max(lines.length, 24) * 20 + 16}px` }}>
          <div className="code-backdrop" aria-hidden="true">
            {lines.map((lineText, idx) => {
              const lineNum = idx + 1;
              const isPc = cpu.pcLine === lineNum;
              const hasErr = errorByLine.has(lineNum);
              return (
                <div
                  key={lineNum}
                  className={`code-backdrop-line ${isPc ? activeRowClass : ''} ${hasErr ? 'code-line-err' : ''}`}
                >
                  {lineText || ' '}
                </div>
              );
            })}
          </div>

          <textarea
            data-testid="assembly-textarea"
            className="code-textarea tabular"
            spellCheck={false}
            value={source}
            rows={Math.max(lines.length, 24)}
            onChange={(e) => store.editSource(e.target.value)}
            onClick={(e) => handleTextareaCursor(e.currentTarget)}
            onKeyUp={(e) => handleTextareaCursor(e.currentTarget)}
          />
        </div>
      </div>

      {!program.ok ? (
        <div className="assembler-error-box tabular" data-testid="assembler-error-box">
          <AlertCircle size={13} className="crimson" style={{ flexShrink: 0, marginTop: 1 }} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {program.errors.slice(0, 3).map((err, i) => (
              <span key={i}>{localizeAssemblerError(err, lang)}</span>
            ))}
          </div>
        </div>
      ) : (
        <div className="isa-tooltip-bar" data-testid="isa-tooltip-bar">
          <CheckCircle2 size={12} className="emerald" style={{ flexShrink: 0 }} />
          {isaHelp ? (
            <span>
              <strong className="cyan tabular">{isaHelp.syntax}</strong>
              <span className="muted"> — {isaHelp.summary}</span>
            </span>
          ) : (
            <span className="muted">{t.hoverHintIdle}</span>
          )}
        </div>
      )}
    </section>
  );
}
