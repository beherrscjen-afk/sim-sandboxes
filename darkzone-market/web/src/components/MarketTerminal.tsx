import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, Lock, ShieldAlert, ShoppingBag, Tag, Trash2, TrendingDown, TrendingUp } from 'lucide-react'
import type { ActionV1, CommodityId, SnapshotV1 } from 'darkzone-market'
import type { FeedbackBanner } from '../engine/useMarketEngine'
import { getGoodName, uiCopy, type Language } from '../i18n/copy'
import { CommodityIcon } from './CommodityIcon'
import { DepthBandsChart } from './DepthBandsChart'

type MarketTerminalProps = {
  lang: Language
  snapshot: SnapshotV1
  histories: Record<CommodityId, number[]>
  selectedAsset: CommodityId
  selectedItemId: number | null
  draftQty: number
  draftPrice: number
  onSelectAsset: (id: CommodityId) => void
  onChangeQty: (qty: number) => void
  onChangePrice: (price: number) => void
  previewListing: (
    assetId: CommodityId,
    qty: number,
    price: number,
  ) => {
    referenceRevision: number
    fee: number
    tax: number
    net: number
    minListingPrice: number
    maxListingPrice: number
    withinLimits: boolean
  } | null
  onDispatch: (action: ActionV1) => unknown
  onShowBanner: (banner: FeedbackBanner) => void
}

function Sparkline({ values, bullish }: { values: number[]; bullish: boolean }) {
  if (values.length < 2) {
    return (
      <svg viewBox="0 0 84 22" className="sparkline" aria-hidden="true">
        <line x1="2" y1="11" x2="82" y2="11" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.5" />
      </svg>
    )
  }
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = Math.max(1, max - min)
  const pts = values
    .map((v, i) => {
      const x = 2 + (i * 80) / (values.length - 1)
      const y = 19 - ((v - min) * 16) / span
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
  return (
    <svg viewBox="0 0 84 22" className={`sparkline ${bullish ? 'spark-up' : 'spark-down'}`} aria-hidden="true">
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  )
}

export function MarketTerminal({
  lang,
  snapshot,
  histories,
  selectedAsset,
  selectedItemId,
  draftQty,
  draftPrice,
  onSelectAsset,
  onChangeQty,
  onChangePrice,
  previewListing,
  onDispatch,
  onShowBanner,
}: MarketTerminalProps) {
  const t = uiCopy[lang]
  const locale = lang === 'zh' ? 'zh-CN' : 'en-US'
  const fmt = (n: number | undefined | null) => (n != null && Number.isFinite(n) ? n.toLocaleString(locale) : '—')
  const [depthOpen, setDepthOpen] = useState(true)
  const [quotedRev, setQuotedRev] = useState<{ asset: CommodityId; rev: number; fee: number; tax: number } | null>(null)

  const market = snapshot.markets[selectedAsset]
  const bestAsk = market.asks[0]?.price
  const bestBid = market.bids[0]?.price
  const ownedTotal = snapshot.player.stock[selectedAsset]
  const sellableCount = snapshot.player.sellable[selectedAsset]
  const markedItems = snapshot.player.warehouse.items.filter(
    (item) => item.assetId === selectedAsset && item.sellableAtTick > snapshot.tick,
  )
  const markedCount = markedItems.length
  const minWashTicks = markedItems.length
    ? Math.max(1, Math.min(...markedItems.map((i) => i.sellableAtTick - snapshot.tick)))
    : 0

  const validQty = Number.isSafeInteger(draftQty) && draftQty >= 1 && draftQty <= 10
  const validPrice = Number.isSafeInteger(draftPrice) && draftPrice >= 1 && draftPrice <= 1_000_000
  const quote = validQty && validPrice ? previewListing(selectedAsset, draftQty, draftPrice) : null

  useEffect(() => {
    if (quote && (!quotedRev || quotedRev.asset !== selectedAsset)) {
      setQuotedRev({ asset: selectedAsset, rev: quote.referenceRevision, fee: quote.fee, tax: quote.tax })
    }
  }, [quote, quotedRev, selectedAsset])

  const quoteStale = Boolean(
    quote &&
      quotedRev &&
      quotedRev.asset === selectedAsset &&
      (quotedRev.rev !== quote.referenceRevision || quotedRev.fee !== quote.fee || quotedRev.tax !== quote.tax),
  )

  const handleRowClick = (id: CommodityId) => {
    onSelectAsset(id)
    setDepthOpen(true)
    const nextM = snapshot.markets[id]
    const nextPrice = nextM.asks[0]?.price ?? nextM.officialPrice
    onChangePrice(nextPrice)
    const nextQ = previewListing(id, draftQty, nextPrice)
    if (nextQ) setQuotedRev({ asset: id, rev: nextQ.referenceRevision, fee: nextQ.fee, tax: nextQ.tax })
  }

  const handleFillPrice = (price: number) => {
    onChangePrice(price)
    const q = validQty ? previewListing(selectedAsset, draftQty, price) : null
    if (q) setQuotedRev({ asset: selectedAsset, rev: q.referenceRevision, fee: q.fee, tax: q.tax })
  }

  const handleBuy = () => {
    if (!bestAsk) {
      onShowBanner({ ok: false, message: t.noAskBanner })
      return
    }
    if (!validQty) {
      onShowBanner({ ok: false, message: t.previewInvalid })
      return
    }
    onDispatch({
      type: 'BUY_NOW',
      payload: {
        assetId: selectedAsset,
        qty: draftQty,
        priceLimit: validPrice ? draftPrice : bestAsk,
      },
    })
  }

  const handleSell = () => {
    if (!validQty) {
      onShowBanner({ ok: false, message: t.previewInvalid })
      return
    }
    if (sellableCount === 0 && ownedTotal > 0) {
      onShowBanner({
        ok: false,
        message: t.markedWarnBanner(getGoodName(lang, selectedAsset), minWashTicks || 24),
        markedHelp: true,
      })
      return
    }
    if (!bestBid) {
      onShowBanner({ ok: false, message: t.noBidBanner })
      return
    }
    onDispatch({
      type: 'SELL_NOW',
      payload: { assetId: selectedAsset, qty: draftQty },
    })
  }

  const handlePostListing = () => {
    if (!quote) {
      onShowBanner({ ok: false, message: t.previewInvalid })
      return
    }
    if (sellableCount === 0 && ownedTotal > 0) {
      onShowBanner({
        ok: false,
        message: t.markedWarnBanner(getGoodName(lang, selectedAsset), minWashTicks || 24),
        markedHelp: true,
      })
      return
    }
    if (!quote.withinLimits) {
      onShowBanner({ ok: false, message: t.previewOutOfRange })
      return
    }
    if (quoteStale) {
      setQuotedRev({ asset: selectedAsset, rev: quote.referenceRevision, fee: quote.fee, tax: quote.tax })
      onShowBanner({ ok: false, message: t.previewQuoteChanged })
      return
    }
    const chosenItem = snapshot.player.warehouse.items.find((i) => i.instanceId === selectedItemId)
    if (chosenItem && chosenItem.assetId === selectedAsset && chosenItem.sellableAtTick > snapshot.tick && draftQty === 1) {
      onShowBanner({
        ok: false,
        message: t.markedWarnBanner(getGoodName(lang, selectedAsset), chosenItem.sellableAtTick - snapshot.tick),
        markedHelp: true,
      })
      return
    }
    const instanceIds =
      chosenItem &&
      chosenItem.assetId === selectedAsset &&
      chosenItem.zone === 'warehouse' &&
      chosenItem.sellableAtTick <= snapshot.tick &&
      draftQty === 1
        ? [chosenItem.instanceId]
        : undefined

    onDispatch({
      type: 'LIST_ITEMS',
      payload: {
        assetId: selectedAsset,
        qty: draftQty,
        price: draftPrice,
        instanceIds,
        maxFee: quote.fee,
        minNet: quote.net,
        referenceRevision: quote.referenceRevision,
      },
    })
  }

  const feeMultiplierWarn = quote && draftPrice > Math.floor((market.officialPrice * 125) / 100)

  return (
    <div className="stack-col">
      <section className="panel panel-notched">
        <div className="panel-head">
          <div className="panel-title-group">
            <h2>{t.marketTitle}</h2>
            <span className="panel-sub">{t.marketHint}</span>
          </div>
          <button
            type="button"
            className="btn-inline"
            onClick={() => setDepthOpen((v) => !v)}
            aria-expanded={depthOpen}
          >
            <span>{t.depthTitle}</span>
            {depthOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>

        <div className="table-scroll">
          <table className="market-table">
            <thead>
              <tr>
                <th>{t.colAsset}</th>
                <th>{t.colHeld}</th>
                <th>{t.colOfficial}</th>
                <th>{t.colRange}</th>
                <th>{t.colAsk}</th>
                <th>{t.colBid}</th>
                <th>{t.colLast}</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.catalog.map((item) => {
                const m = snapshot.markets[item.id]
                const isSelected = item.id === selectedAsset
                const total = snapshot.player.stock[item.id]
                const sellable = snapshot.player.sellable[item.id]
                const lockedQty = Math.max(0, total - sellable)
                const ask = m.asks[0]?.price
                const bid = m.bids[0]?.price
                const bullish = m.price >= m.officialPrice
                const series = histories[item.id] ?? [m.price]

                return (
                  <tr
                    key={item.id}
                    className={`market-row ${isSelected ? 'selected' : ''}`}
                    onClick={() => handleRowClick(item.id)}
                  >
                    <td>
                      <button
                        type="button"
                        className="asset-row-btn"
                        aria-pressed={isSelected}
                        onClick={(e) => {
                          e.stopPropagation()
                          handleRowClick(item.id)
                        }}
                      >
                        <span className={`tier-pip tier-${item.tier}`}>T{item.tier}</span>
                        <CommodityIcon id={item.id} className="w-4 h-4 shrink-0" />
                        <span className="asset-name">{getGoodName(lang, item.id)}</span>
                        <span className="dim-tag">
                          {item.width}×{item.height}
                        </span>
                      </button>
                    </td>
                    <td>
                      <span className="held-cell">
                        <strong>{sellable}</strong>
                        <span className="muted-inline">/{total}</span>
                        {lockedQty > 0 && (
                          <span className="marked-mini" title={t.markedCountTag}>
                            <Lock size={10} />
                            {lockedQty}
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="mono-num">{fmt(m.officialPrice)}</td>
                    <td className="mono-num range-cell">
                      {fmt(m.minListingPrice)}–{fmt(m.maxListingPrice)}
                    </td>
                    <td className="mono-num ask-color">{fmt(ask)}</td>
                    <td className="mono-num bid-color">{fmt(bid)}</td>
                    <td>
                      <div className="last-cell">
                        <span className={`mono-num ${bullish ? 'up-text' : 'down-text'}`}>
                          {bullish ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
                          {fmt(m.price)}
                        </span>
                        <Sparkline values={series} bullish={bullish} />
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {depthOpen && (
          <DepthBandsChart
            lang={lang}
            assetId={selectedAsset}
            market={market}
            onSelectPrice={handleFillPrice}
          />
        )}

        <div className="workbench-box">
          <div className="workbench-head">
            <div className="workbench-asset">
              <CommodityIcon id={selectedAsset} className="w-5 h-5 icon-amber" />
              <strong>{getGoodName(lang, selectedAsset)}</strong>
              <span className="chip-muted">
                {t.colHeld}: {sellableCount} / {ownedTotal}
              </span>
            </div>
            <div className="quick-price-pills">
              <button
                type="button"
                className="btn-chip"
                disabled={!bestAsk}
                onClick={() => bestAsk && handleFillPrice(bestAsk)}
              >
                {t.fillBestAsk} {bestAsk ? fmt(bestAsk) : ''}
              </button>
              <button
                type="button"
                className="btn-chip"
                disabled={!bestAsk || bestAsk <= market.minListingPrice}
                onClick={() => bestAsk && handleFillPrice(Math.max(market.minListingPrice, bestAsk - 1))}
              >
                {t.undercutAsk}
              </button>
              <button
                type="button"
                className="btn-chip"
                disabled={!bestBid}
                onClick={() => bestBid && handleFillPrice(bestBid)}
              >
                {t.fillBestBid} {bestBid ? fmt(bestBid) : ''}
              </button>
            </div>
          </div>

          {sellableCount === 0 && markedCount > 0 && (
            <div className="marked-notice-inline">
              <ShieldAlert size={16} />
              <span>{t.markedWarnBanner(getGoodName(lang, selectedAsset), minWashTicks)}</span>
            </div>
          )}

          <div className="workbench-inputs">
            <div className="input-group">
              <label htmlFor="trade-qty">{t.qtyLabel}</label>
              <div className="qty-stepper">
                {[1, 2, 5, 10].map((q) => (
                  <button
                    key={q}
                    type="button"
                    className={`btn-step ${draftQty === q ? 'active' : ''}`}
                    onClick={() => onChangeQty(q)}
                  >
                    {q}
                  </button>
                ))}
                <input
                  id="trade-qty"
                  type="number"
                  min={1}
                  max={10}
                  step={1}
                  value={draftQty}
                  onChange={(e) => onChangeQty(Math.max(1, Math.min(10, Math.trunc(Number(e.target.value) || 1))))}
                />
              </div>
            </div>

            <div className="input-group">
              <label htmlFor="trade-price">{t.priceLabel}</label>
              <input
                id="trade-price"
                type="number"
                min={1}
                max={1000000}
                step={1}
                className="price-input"
                value={draftPrice}
                onChange={(e) => {
                  const val = Math.trunc(Number(e.target.value) || 0)
                  onChangePrice(val)
                  if (val > 0 && validQty) {
                    const q = previewListing(selectedAsset, draftQty, val)
                    if (q) setQuotedRev({ asset: selectedAsset, rev: q.referenceRevision, fee: q.fee, tax: q.tax })
                  }
                }}
              />
            </div>

            <div className="workbench-actions">
              <button
                type="button"
                className="btn-primary"
                disabled={snapshot.ended || !bestAsk}
                onClick={handleBuy}
              >
                <ShoppingBag size={15} />
                <span>{t.buyNow}</span>
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={snapshot.ended}
                onClick={handleSell}
              >
                <span>{t.sellNow}</span>
              </button>
              <button
                type="button"
                className="btn-amber-outline"
                disabled={snapshot.ended || !quote?.withinLimits}
                onClick={handlePostListing}
              >
                <Tag size={15} />
                <span>{t.postListing}</span>
              </button>
            </div>
          </div>

          <div className={`quote-preview-card ${quote && !quote.withinLimits ? 'quote-invalid' : ''}`}>
            <div className="quote-preview-head">
              <span>{t.previewTitle}</span>
              {quote && (
                <span className={`quote-tier-badge ${feeMultiplierWarn ? 'tier-warn' : ''}`}>
                  {!quote.withinLimits
                    ? t.previewOutOfRange
                    : feeMultiplierWarn
                      ? t.previewTierElevated
                      : t.previewTierNormal}
                </span>
              )}
            </div>

            {quote ? (
              <div className="quote-breakdown-grid">
                <div className="quote-cell quote-fee">
                  <span className="q-label">{t.previewFeeImmediate}</span>
                  <strong className="q-val">-{fmt(quote.fee)}</strong>
                </div>
                <div className="quote-cell quote-tax">
                  <span className="q-label">
                    {t.previewTaxOnFill} ({(snapshot.economy.taxBps / 100).toFixed(2)}%)
                  </span>
                  <strong className="q-val">-{fmt(quote.tax)}</strong>
                </div>
                <div className="quote-cell quote-net">
                  <span className="q-label">{t.previewNetReceive}</span>
                  <strong className="q-val up-text">{fmt(quote.net)}</strong>
                </div>
              </div>
            ) : (
              <p className="muted-inline">{t.previewInvalid}</p>
            )}

            {quoteStale && <p className="quote-stale-msg">{t.previewQuoteChanged}</p>}
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <div className="panel-title-group">
            <h2>{t.ordersTitle}</h2>
            <span className="panel-sub">{t.ordersCap}</span>
          </div>
          <span className="chip-muted">
            {snapshot.player.orders.length} / 8
          </span>
        </div>

        {snapshot.player.orders.length === 0 ? (
          <p className="empty-state">{t.ordersEmpty}</p>
        ) : (
          <div className="orders-list">
            {snapshot.player.orders.map((order) => (
              <div key={order.id} className="order-row">
                <div className="order-info">
                  <CommodityIcon id={order.assetId} className="w-4 h-4 icon-amber" />
                  <strong>{getGoodName(lang, order.assetId)}</strong>
                  <span className="mono-num">
                    ×{order.qty} @ {fmt(order.price)}
                  </span>
                  <span className="chip-muted">
                    {t.orderTaxTag} {(order.taxBps / 100).toFixed(2)}%
                  </span>
                </div>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  disabled={snapshot.ended}
                  onClick={() =>
                    onDispatch({
                      type: 'CANCEL_LISTING',
                      payload: { assetId: order.assetId, orderId: order.id },
                    })
                  }
                >
                  <Trash2 size={13} />
                  <span>{t.cancelOrder}</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
