import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, LayoutGrid, Lock, RotateCw, Sparkles, Tag, XCircle } from 'lucide-react'
import type { ActionV1, CommodityId, SnapshotV1 } from 'darkzone-market'
import type { GridItemView } from '../engine/types'
import { getGoodName, uiCopy, type Language } from '../i18n/copy'
import { CommodityIcon } from './CommodityIcon'

type TacticalWarehouseProps = {
  lang: Language
  snapshot: SnapshotV1
  selectedItemId: number | null
  onSelectItem: (id: number | null) => void
  onSelectAssetForTrade: (assetId: CommodityId) => void
  onDispatch: (action: ActionV1) => unknown
}

type DragState = {
  item: GridItemView
  rotated: boolean
  pointerX: number
  pointerY: number
  startX: number
  startY: number
  active: boolean
  hoverZone: 'warehouse' | 'backpack' | null
  hoverX: number
  hoverY: number
}

function canPlaceLocally(
  items: SnapshotV1['player']['warehouse']['items'],
  movingId: number,
  zone: 'warehouse' | 'backpack',
  width: number,
  height: number,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  if (x < 0 || y < 0 || x + w > width || y + h > height) return false
  for (const other of items) {
    if (other.instanceId === movingId || other.zone !== zone) continue
    if (x < other.x + other.width && x + w > other.x && y < other.y + other.height && y + h > other.y) {
      return false
    }
  }
  return true
}

export function TacticalWarehouse({
  lang,
  snapshot,
  selectedItemId,
  onSelectItem,
  onSelectAssetForTrade,
  onDispatch,
}: TacticalWarehouseProps) {
  const t = uiCopy[lang]
  const w = snapshot.player.warehouse

  const warehouseRef = useRef<HTMLDivElement | null>(null)
  const backpackRef = useRef<HTMLDivElement | null>(null)

  const [drag, setDrag] = useState<DragState | null>(null)
  const [showExpansionInfo, setShowExpansionInfo] = useState(false)

  const selectedItem = w.items.find(
    (i): i is GridItemView => i.instanceId === selectedItemId && i.zone !== 'listed',
  ) ?? null
  const cashTotal = snapshot.player.cash + snapshot.player.locked
  const nextGridLabel = w.capacity === 100 ? '10×15 (150)' : w.capacity === 150 ? '10×20 (200)' : null
  const expansionReady = w.nextExpansionCash !== null && cashTotal >= w.nextExpansionCash

  const getDef = (id: CommodityId) => snapshot.catalog.find((c) => c.id === id)!

  const dimsFor = (item: GridItemView, rotated: boolean) => {
    const def = getDef(item.assetId)
    return {
      w: rotated ? def.height : def.width,
      h: rotated ? def.width : def.height,
    }
  }

  // Keyboard R to rotate selected/dragging item, Arrow keys to nudge selected item
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      if (snapshot.ended) return

      if (e.key === 'r' || e.key === 'R') {
        if (drag?.active) {
          e.preventDefault()
          setDrag((prev) => (prev ? { ...prev, rotated: !prev.rotated } : null))
          return
        }
        if (selectedItem) {
          const def = getDef(selectedItem.assetId)
          if (def.width !== def.height) {
            e.preventDefault()
            onDispatch({
              type: 'ROTATE_ITEM',
              payload: { instanceId: selectedItem.instanceId, expectedRevision: selectedItem.revision },
            })
          }
        }
      } else if (selectedItem && !drag?.active) {
        const deltas: Record<string, [number, number]> = {
          ArrowUp: [0, -1],
          ArrowDown: [0, 1],
          ArrowLeft: [-1, 0],
          ArrowRight: [1, 0],
        }
        const d = deltas[e.key]
        if (d) {
          e.preventDefault()
          const nx = selectedItem.x + d[0]
          const ny = selectedItem.y + d[1]
          if (nx >= 0 && ny >= 0) {
            onDispatch({
              type: 'MOVE_ITEM',
              payload: {
                instanceId: selectedItem.instanceId,
                zone: selectedItem.zone,
                x: nx,
                y: ny,
                expectedRevision: selectedItem.revision,
              },
            })
          }
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [drag?.active, selectedItem, snapshot.ended, onDispatch])

  // Pointer drag tracking
  useEffect(() => {
    if (!drag) return

    const resolveTarget = (clientX: number, clientY: number, item: GridItemView, rotated: boolean) => {
      const zones = [
        { zone: 'warehouse' as const, el: warehouseRef.current, model: w.warehouse },
        { zone: 'backpack' as const, el: backpackRef.current, model: w.backpack },
      ]
      for (const z of zones) {
        if (!z.el) continue
        const rect = z.el.getBoundingClientRect()
        if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
          const { w: iw, h: ih } = dimsFor(item, rotated)
          const cellW = rect.width / z.model.width
          const cellH = rect.height / z.model.height
          const rawX = Math.floor((clientX - rect.left) / cellW - (iw - 1) * 0.35)
          const rawY = Math.floor((clientY - rect.top) / cellH - (ih - 1) * 0.35)
          const cx = Math.max(0, Math.min(z.model.width - iw, rawX))
          const cy = Math.max(0, Math.min(z.model.height - ih, rawY))
          return { hoverZone: z.zone, hoverX: cx, hoverY: cy }
        }
      }
      return { hoverZone: null, hoverX: 0, hoverY: 0 }
    }

    const onMove = (e: PointerEvent) => {
      setDrag((prev) => {
        if (!prev) return null
        const dist = Math.hypot(e.clientX - prev.startX, e.clientY - prev.startY)
        const active = prev.active || dist > 5
        const target = active ? resolveTarget(e.clientX, e.clientY, prev.item, prev.rotated) : prev
        return {
          ...prev,
          active,
          pointerX: e.clientX,
          pointerY: e.clientY,
          hoverZone: target.hoverZone,
          hoverX: target.hoverX,
          hoverY: target.hoverY,
        }
      })
    }

    const onUp = (e: PointerEvent) => {
      setDrag((prev) => {
        if (!prev) return null
        if (!prev.active) {
          const nextSelected = selectedItemId === prev.item.instanceId ? null : prev.item.instanceId
          onSelectItem(nextSelected)
          if (nextSelected !== null) onSelectAssetForTrade(prev.item.assetId)
          return null
        }
        const target = resolveTarget(e.clientX, e.clientY, prev.item, prev.rotated)
        if (target.hoverZone) {
          onSelectItem(prev.item.instanceId)
          onDispatch({
            type: 'MOVE_ITEM',
            payload: {
              instanceId: prev.item.instanceId,
              zone: target.hoverZone,
              x: target.hoverX,
              y: target.hoverY,
              rotated: prev.rotated,
              expectedRevision: prev.item.revision,
            },
          })
        }
        return null
      })
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [drag !== null, w.warehouse, w.backpack, selectedItemId, onSelectItem, onSelectAssetForTrade, onDispatch])

  const handleGridCellClick = (zone: 'warehouse' | 'backpack', clientX: number, clientY: number) => {
    if (!selectedItem || snapshot.ended) return
    const el = zone === 'warehouse' ? warehouseRef.current : backpackRef.current
    const model = zone === 'warehouse' ? w.warehouse : w.backpack
    if (!el) return
    const rect = el.getBoundingClientRect()
    const col = Math.max(0, Math.min(model.width - 1, Math.floor(((clientX - rect.left) * model.width) / rect.width)))
    const row = Math.max(0, Math.min(model.height - 1, Math.floor(((clientY - rect.top) * model.height) / rect.height)))
    onDispatch({
      type: 'MOVE_ITEM',
      payload: {
        instanceId: selectedItem.instanceId,
        zone,
        x: col,
        y: row,
        expectedRevision: selectedItem.revision,
      },
    })
  }

  const renderGridItems = (zone: 'warehouse' | 'backpack', cols: number, rows: number) => {
    const zoneItems = w.items.filter((item): item is GridItemView => item.zone === zone)
    const ghostVisible = drag?.active && drag.hoverZone === zone
    const ghostDims = drag ? dimsFor(drag.item, drag.rotated) : { w: 1, h: 1 }
    const ghostValid =
      ghostVisible && drag
        ? canPlaceLocally(
            w.items,
            drag.item.instanceId,
            zone,
            cols,
            rows,
            drag.hoverX,
            drag.hoverY,
            ghostDims.w,
            ghostDims.h,
          )
        : false

    return (
      <>
        {ghostVisible && drag && (
          <div
            className={`grid-ghost ${ghostValid ? 'ghost-ok' : 'ghost-bad'}`}
            style={{
              left: `${(drag.hoverX * 100) / cols}%`,
              top: `${(drag.hoverY * 100) / rows}%`,
              width: `${(ghostDims.w * 100) / cols}%`,
              height: `${(ghostDims.h * 100) / rows}%`,
            }}
          />
        )}

        {zoneItems.map((item) => {
          const def = getDef(item.assetId)
          const remainingMark = Math.max(0, item.sellableAtTick - snapshot.tick)
          const isMarked = remainingMark > 0
          const isSelected = item.instanceId === selectedItemId
          const isBeingDragged = drag?.active && drag.item.instanceId === item.instanceId

          return (
            <button
              key={item.instanceId}
              type="button"
              data-item={item.instanceId}
              data-marked={isMarked}
              aria-pressed={isSelected}
              title={`${getGoodName(lang, item.assetId)} #${item.instanceId}${isMarked ? ` · ${remainingMark}T` : ''}`}
              className={`stash-item tier-bg-${def.tier} ${isMarked ? 'is-marked' : ''} ${isSelected ? 'is-selected' : ''} ${isBeingDragged ? 'is-dragging-source' : ''}`}
              style={{
                left: `${(item.x * 100) / cols}%`,
                top: `${(item.y * 100) / rows}%`,
                width: `${(item.width * 100) / cols}%`,
                height: `${(item.height * 100) / rows}%`,
              }}
              onPointerDown={(e) => {
                if (e.button !== 0 || snapshot.ended) return
                e.stopPropagation()
                setDrag({
                  item,
                  rotated: item.rotated,
                  pointerX: e.clientX,
                  pointerY: e.clientY,
                  startX: e.clientX,
                  startY: e.clientY,
                  active: false,
                  hoverZone: null,
                  hoverX: item.x,
                  hoverY: item.y,
                })
              }}
            >
              <span className="stash-dim-tag">
                {item.width}×{item.height}
              </span>
              <CommodityIcon id={item.assetId} className="stash-icon" />
              {isMarked && (
                <span className="stash-lock-badge">
                  <Lock size={9} />
                  <span>{remainingMark}</span>
                </span>
              )}
            </button>
          )
        })}
      </>
    )
  }

  const pctWarehouse = (w.warehouseGridUsedSlots / w.capacity) * 100
  const pctBackpack = (w.backpackUsedSlots / w.capacity) * 100
  const pctListed = (w.listedUsedSlots / w.capacity) * 100

  return (
    <section className="panel panel-notched">
      <div className="panel-head">
        <div className="panel-title-group">
          <h2>{t.warehouseTitle}</h2>
          <span className="panel-sub">
            {w.warehouse.width}×{w.warehouse.height} + 4×4
          </span>
        </div>

        <div className="warehouse-toolbar">
          <button
            type="button"
            className="btn-ghost btn-sm"
            disabled={
              snapshot.ended ||
              !selectedItem ||
              getDef(selectedItem.assetId).width === getDef(selectedItem.assetId).height
            }
            onClick={() =>
              selectedItem &&
              onDispatch({
                type: 'ROTATE_ITEM',
                payload: { instanceId: selectedItem.instanceId, expectedRevision: selectedItem.revision },
              })
            }
          >
            <RotateCw size={13} />
            <span>{t.rotateBtn}</span>
          </button>

          <button
            type="button"
            className="btn-primary btn-sm"
            disabled={snapshot.ended}
            onClick={() => onDispatch({ type: 'AUTO_ORGANIZE_WAREHOUSE', payload: {} })}
          >
            <Sparkles size={13} />
            <span>{t.organizeBtn}</span>
          </button>

          {selectedItem && (
            <button type="button" className="btn-ghost btn-sm" onClick={() => onSelectItem(null)}>
              <XCircle size={13} />
              <span>{t.deselectBtn}</span>
            </button>
          )}
        </div>
      </div>

      {/* 3-segment capacity progress + expansion control */}
      <div className="capacity-card">
        <div className="capacity-top-row">
          <div className="capacity-numbers">
            <span>{t.capacityUsedLabel}</span>
            <strong className="mono-num">
              {w.totalQuotaUsed} / {w.capacity}
            </strong>
          </div>

          <button
            type="button"
            className={`expansion-btn ${expansionReady ? 'ready-glow' : ''}`}
            onClick={() => setShowExpansionInfo((v) => !v)}
          >
            <LayoutGrid size={13} />
            <span>
              {w.nextExpansionCash === null
                ? t.expansionMaxed
                : expansionReady && nextGridLabel
                  ? `${t.expansionReady} ${nextGridLabel}`
                  : t.expansionNext(w.nextExpansionCash, nextGridLabel!)}
            </span>
            <ArrowUpRight size={13} />
          </button>
        </div>

        <div className="capacity-bar" role="progressbar" aria-valuenow={w.totalQuotaUsed} aria-valuemax={w.capacity}>
          <div className="cap-seg cap-wh" style={{ width: `${pctWarehouse}%` }} />
          <div className="cap-seg cap-bp" style={{ width: `${pctBackpack}%` }} />
          <div className="cap-seg cap-ls" style={{ width: `${pctListed}%` }} />
        </div>

        <div className="capacity-legend">
          <span>
            <i className="swatch swatch-wh" />
            {t.capWarehouse} {w.warehouseGridUsedSlots}
          </span>
          <span>
            <i className="swatch swatch-bp" />
            {t.capBackpack} {w.backpackUsedSlots}/16
          </span>
          <span>
            <i className="swatch swatch-ls" />
            {t.capListed} {w.listedUsedSlots}
          </span>
        </div>

        {showExpansionInfo && (
          <div className="expansion-popover">
            <strong>{t.expansionModalTitle}</strong>
            <p>{t.expansionRuleDesc}</p>
            <div className="expansion-tier-row">
              <span>10×10 (100)</span>
              <span>→</span>
              <span className={w.capacity >= 150 ? 'up-text' : ''}>65,000 → 10×15 (150)</span>
              <span>→</span>
              <span className={w.capacity >= 200 ? 'up-text' : ''}>100,000 → 10×20 (200)</span>
            </div>
          </div>
        )}
      </div>

      {/* Dual Stash Grids */}
      <div className="stash-grids-layout">
        <div className="stash-zone-col stash-main-col">
          <div className="zone-label-row">
            <h3>
              {t.mainGridLabel} ({w.warehouse.width}×{w.warehouse.height})
            </h3>
          </div>
          <div
            ref={warehouseRef}
            className="tactical-grid"
            style={
              {
                '--cols': w.warehouse.width,
                '--rows': w.warehouse.height,
              } as React.CSSProperties
            }
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('[data-item]')) return
              handleGridCellClick('warehouse', e.clientX, e.clientY)
            }}
          >
            {renderGridItems('warehouse', w.warehouse.width, w.warehouse.height)}
          </div>
        </div>

        <div className="stash-zone-col stash-bp-col">
          <div className="zone-label-row">
            <h3>{t.backpackGridLabel}</h3>
          </div>
          <div
            ref={backpackRef}
            className="tactical-grid"
            style={
              {
                '--cols': w.backpack.width,
                '--rows': w.backpack.height,
              } as React.CSSProperties
            }
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('[data-item]')) return
              handleGridCellClick('backpack', e.clientX, e.clientY)
            }}
          >
            {renderGridItems('backpack', w.backpack.width, w.backpack.height)}
          </div>

          <div className="stash-legend-box">
            <div className="legend-marker-row">
              <span className="legend-hatch-chip" />
              <span>{t.markedLegend}</span>
            </div>
            <p className="muted-note">{t.moveToBackpackHint}</p>
          </div>
        </div>
      </div>

      {/* Selected item inspector or drag hint */}
      <div className="selection-inspector">
        {selectedItem ? (
          <div className="selected-bar">
            <div className="selected-meta">
              <CommodityIcon id={selectedItem.assetId} className="w-4 h-4 icon-amber" />
              <strong>
                {getGoodName(lang, selectedItem.assetId)} #{selectedItem.instanceId}
              </strong>
              <span className="chip-muted">
                {selectedItem.width}×{selectedItem.height}
              </span>
              {selectedItem.sellableAtTick > snapshot.tick ? (
                <span className="badge-marked-inline">
                  <Lock size={11} />
                  {t.selectedMarked(selectedItem.sellableAtTick - snapshot.tick)}
                </span>
              ) : (
                <span className="badge-sellable-inline">{t.selectedSellable}</span>
              )}
            </div>
            {selectedItem.sellableAtTick <= snapshot.tick && selectedItem.zone === 'warehouse' && (
              <button
                type="button"
                className="btn-chip"
                onClick={() => onSelectAssetForTrade(selectedItem.assetId)}
              >
                <Tag size={12} />
                <span>{t.quickListThis}</span>
              </button>
            )}
          </div>
        ) : (
          <p className="muted-note">{t.dragHint}</p>
        )}
      </div>

      {/* Floating drag ghost */}
      {drag?.active && (
        <div
          className={`drag-floating-ghost tier-bg-${getDef(drag.item.assetId).tier} ${drag.item.sellableAtTick > snapshot.tick ? 'is-marked' : ''}`}
          style={{
            left: drag.pointerX + 12,
            top: drag.pointerY + 12,
            width: dimsFor(drag.item, drag.rotated).w * 34,
            height: dimsFor(drag.item, drag.rotated).h * 34,
          }}
        >
          <CommodityIcon id={drag.item.assetId} className="w-5 h-5" />
          <span className="drag-rot-hint">R</span>
        </div>
      )}
    </section>
  )
}
