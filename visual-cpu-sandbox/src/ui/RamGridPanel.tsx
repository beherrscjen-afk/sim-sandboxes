import { useState } from 'react';
import { HardDrive } from 'lucide-react';
import { GAMEPAD_PORT_ADDR, VRAM_START } from '../engine/index.ts';
import { UI_TEXT, useI18n } from './i18n.ts';
import { useCpuStore } from './useCpuStore.ts';

function fmtHex2(n: number): string {
  return n.toString(16).toUpperCase().padStart(2, '0');
}

function fmtBin8(n: number): string {
  return n.toString(2).padStart(8, '0');
}

export function RamGridPanel() {
  const cpu = useCpuStore((s) => s.cpu);
  const { lang } = useI18n();
  const t = UI_TEXT[lang].ram;

  const [radix, setRadix] = useState<'HEX' | 'DEC'>('HEX');
  const [selectedAddr, setSelectedAddr] = useState<number>(VRAM_START);

  const inspectedAddr =
    cpu.lastMemWriteAddr ?? cpu.lastMemReadAddr ?? selectedAddr;
  const inspectedVal = cpu.ram[inspectedAddr] ?? 0;
  const isInspectedVram = inspectedAddr >= VRAM_START;
  const isInspectedPad = inspectedAddr === GAMEPAD_PORT_ADDR;

  return (
    <section className="panel" data-testid="ram-panel">
      <div className="panel-header">
        <span className="panel-title">
          <HardDrive size={12} className="amber" />
          <span>{t.title}</span>
        </span>
        <button
          type="button"
          data-testid="ram-radix-btn"
          className="btn btn-cyan"
          onClick={() => setRadix((r) => (r === 'HEX' ? 'DEC' : 'HEX'))}
        >
          {radix === 'HEX' ? t.hexBtn : t.decBtn}
        </button>
      </div>

      <div className="ram-legend-bar tabular">
        <span className="legend-item">
          <span className="legend-swatch swatch-read" />
          <span>{t.legendRead}</span>
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-write" />
          <span>{t.legendWrite}</span>
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-pad" />
          <span>{t.legendPad} (0x37)</span>
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-vram" />
          <span>{t.legendVram} (0x38–0x3F)</span>
        </span>
      </div>

      <div className="ram-grid-wrap tabular" data-testid="ram-grid">
        {Array.from({ length: 8 }).map((_, row) => {
          const baseAddr = row * 8;
          const isVramRow = baseAddr >= VRAM_START;
          return (
            <div key={row} className="ram-row">
              <div className={`ram-row-label ${isVramRow ? 'emerald' : 'muted'}`}>
                <span>0x{fmtHex2(baseAddr)}</span>
                {isVramRow && <span style={{ fontSize: 8.5 }}>{t.vramRowTag}</span>}
              </div>

              <div className="ram-row-cells">
                {Array.from({ length: 8 }).map((__, col) => {
                  const addr = baseAddr + col;
                  const val = cpu.ram[addr] ?? 0;
                  const isRead = cpu.lastMemReadAddr === addr;
                  const isWrite = cpu.lastMemWriteAddr === addr;
                  const isPad = addr === GAMEPAD_PORT_ADDR;
                  const isSelected = selectedAddr === addr;
                  return (
                    <button
                      key={addr}
                      type="button"
                      data-testid={`ram-cell-${addr}`}
                      data-read={isRead ? 'true' : 'false'}
                      data-write={isWrite ? 'true' : 'false'}
                      className={`ram-cell ${isVramRow ? 'ram-cell-vram' : ''} ${isPad ? 'ram-cell-pad' : ''} ${isRead ? 'ram-cell-read' : ''} ${isWrite ? 'ram-cell-write' : ''} ${isSelected ? 'ram-cell-selected' : ''} ${val > 0 ? 'ram-cell-nonzero' : ''}`}
                      onClick={() => setSelectedAddr(addr)}
                      title={`0x${fmtHex2(addr)} (${addr}) = ${val} (0b${fmtBin8(val)})`}
                    >
                      <span className="ram-cell-addr">
                        {isPad ? t.padCellTag : fmtHex2(addr)}
                      </span>
                      <span className="ram-cell-val">
                        {radix === 'HEX' ? fmtHex2(val) : val}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="ram-inspector tabular" data-testid="ram-inspector">
        <div className="ram-insp-item">
          <span className="muted">{t.inspectorAddr}</span>
          <strong className="cyan">
            0x{fmtHex2(inspectedAddr)} ({inspectedAddr})
          </strong>
        </div>
        <div className="ram-insp-item">
          <span className="muted">{t.inspectorVal}</span>
          <strong>
            {inspectedVal} / 0x{fmtHex2(inspectedVal)}
          </strong>
        </div>
        <div className="ram-insp-item">
          <span className="muted">{t.inspectorBin}</span>
          <span className="amber">{fmtBin8(inspectedVal)}</span>
        </div>
        <div className="ram-insp-item">
          <span
            className={`pill ${
              isInspectedVram ? 'pill-emerald' : isInspectedPad ? 'pill-amber' : ''
            }`}
          >
            {isInspectedVram
              ? t.inspectorRegionVram
              : isInspectedPad
                ? t.inspectorRegionPad
                : t.inspectorRegionRam}
          </span>
        </div>
      </div>
    </section>
  );
}
