import { useState } from 'react'
import { Flame, RefreshCw, ShieldAlert, Sliders } from 'lucide-react'
import { barterIds, eventIds, type ActionV1, type CommodityId, type SnapshotV1 } from 'darkzone-market'
import type { BarterId, EventId } from '../engine/types'
import { getContactLabel, getEventLabel, getGoodName, uiCopy, type Language } from '../i18n/copy'
import { CommodityIcon } from './CommodityIcon'

type DisasterCommandPanelProps = {
  lang: Language
  snapshot: SnapshotV1
  onRequestDisaster: (event: EventId, assetId?: CommodityId) => void
  onDispatch: (action: ActionV1) => unknown
}

const targetedEvents = new Set<EventId>(['STATE_DUMP', 'SHORTAGE'])

export function DisasterCommandPanel({
  lang,
  snapshot,
  onRequestDisaster,
  onDispatch,
}: DisasterCommandPanelProps) {
  const t = uiCopy[lang]
  const locale = lang === 'zh' ? 'zh-CN' : 'en-US'
  const fmt = (n: number) => n.toLocaleString(locale)
  const [targetAsset, setTargetAsset] = useState<CommodityId>('field_medkit')
  const [draftTaxBps, setDraftTaxBps] = useState<number>(snapshot.economy.baseTaxBps)
  const [refreshOfferId, setRefreshOfferId] = useState<BarterId>('special_offer')

  const e = snapshot.economy

  return (
    <section className="panel panel-hazard">
      <div className="panel-head">
        <div className="panel-title-group">
          <div className="hazard-title-row">
            <Flame size={16} className="icon-orange" />
            <h2>{t.disasterTitle}</h2>
          </div>
        </div>
        <span className="badge-human-only">{t.disasterBadge}</span>
      </div>

      {/* Public Treasury Balances */}
      <div className="public-cash-grid">
        <div className="pub-cash-box">
          <span>{t.publicAvailable}</span>
          <strong className="mono-num up-text">{fmt(e.publicAvailable)}</strong>
        </div>
        <div className="pub-cash-box">
          <span>{t.publicSealed}</span>
          <strong className="mono-num icon-amber">{fmt(e.publicSealed)}</strong>
        </div>
        <div className="pub-cash-box">
          <span>{t.publicFrozen}</span>
          <strong className="mono-num">{fmt(e.publicFrozen)}</strong>
        </div>
      </div>

      {/* State Warehouse 7-Commodity Stock */}
      <div className="state-stock-block">
        <h3>{t.publicStockTitle}</h3>
        <div className="state-stock-grid">
          {snapshot.catalog.map((item) => {
            const qty = e.publicStock[item.id] ?? 0
            const isTarget = item.id === targetAsset
            return (
              <button
                key={item.id}
                type="button"
                className={`state-stock-chip ${isTarget ? 'selected' : ''}`}
                onClick={() => setTargetAsset(item.id)}
                title={t.disasterTargetLabel}
              >
                <CommodityIcon id={item.id} className="w-3.5 h-3.5" />
                <span className="ss-name">{getGoodName(lang, item.id)}</span>
                <strong className={`mono-num ${qty > 0 ? 'up-text' : 'muted-inline'}`}>{qty}</strong>
              </button>
            )
          })}
        </div>
      </div>

      {/* Target selector + 5 Disasters */}
      <div className="disaster-target-bar">
        <label htmlFor="disaster-target-select">{t.disasterTargetLabel}</label>
        <select
          id="disaster-target-select"
          value={targetAsset}
          onChange={(e) => setTargetAsset(e.target.value as CommodityId)}
        >
          {snapshot.catalog.map((item) => (
            <option key={item.id} value={item.id}>
              {getGoodName(lang, item.id)} ({lang === 'zh' ? '官仓余量' : 'Stock'}: {e.publicStock[item.id] ?? 0})
            </option>
          ))}
        </select>
      </div>

      <div className="disaster-grid">
        {eventIds.map((ev) => {
          const activeEntry = snapshot.activeEvents.find((a) => a.event === ev)
          const readyAt = snapshot.eventReadyAt[ev] ?? 0
          const cooldownLeft = Math.max(0, readyAt - snapshot.tick)
          const isTargeted = targetedEvents.has(ev)
          const noDumpStock = ev === 'STATE_DUMP' && (e.publicStock[targetAsset] ?? 0) <= 0
          const disabled = snapshot.ended || Boolean(activeEntry) || cooldownLeft > 0 || noDumpStock

          return (
            <button
              key={ev}
              type="button"
              className={`disaster-btn ${activeEntry ? 'is-active' : ''}`}
              disabled={disabled}
              onClick={() => onRequestDisaster(ev, isTargeted ? targetAsset : undefined)}
            >
              <div className="disaster-btn-top">
                <strong>{getEventLabel(lang, ev)}</strong>
                <span className={`disaster-state ${activeEntry ? 'st-active' : cooldownLeft > 0 ? 'st-cd' : 'st-ready'}`}>
                  {activeEntry
                    ? t.disasterActive(Math.max(0, activeEntry.endsAt - snapshot.tick))
                    : cooldownLeft > 0
                      ? t.disasterCooldown(cooldownLeft)
                      : t.disasterReady}
                </span>
              </div>
              <p className="disaster-desc">{t.disasterDetails[ev]}</p>
              {activeEntry?.assetId && (
                <span className="disaster-target-tag">
                  <ShieldAlert size={11} />
                  {getGoodName(lang, activeEntry.assetId)}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {snapshot.mode === 'sandbox' && (
        <div className="sandbox-gm-bar">
          <div className="gm-title">
            <Sliders size={13} />
            <span>{t.sandboxToolsTitle}</span>
          </div>
          <div className="gm-controls">
            <div className="gm-group">
              <label htmlFor="gm-tax">{t.sandboxTaxLabel}</label>
              <input
                id="gm-tax"
                type="number"
                min={0}
                max={800}
                step={25}
                value={draftTaxBps}
                onChange={(ev) => setDraftTaxBps(Math.max(0, Math.min(800, Math.trunc(Number(ev.target.value) || 0))))}
              />
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => onDispatch({ type: 'SET_TAX', payload: { bps: draftTaxBps } })}
              >
                {t.sandboxSetTax}
              </button>
            </div>

            <div className="gm-group">
              <select
                aria-label={t.sandboxRefreshContact}
                value={refreshOfferId}
                onChange={(ev) => setRefreshOfferId(ev.target.value as BarterId)}
              >
                {barterIds.map((id) => (
                  <option key={id} value={id}>
                    {getContactLabel(lang, id)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => onDispatch({ type: 'REFRESH_CONTACT', payload: { offerId: refreshOfferId } })}
              >
                <RefreshCw size={12} />
                <span>{t.sandboxRefreshContact}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
