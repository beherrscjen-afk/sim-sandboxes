import { BookmarkCheck, Crosshair, Layers } from 'lucide-react'
import type { CommodityId } from 'darkzone-market'
import type { MarketView } from '../engine/types'
import { getGoodName, uiCopy, type Language } from '../i18n/copy'

type DepthBandsChartProps = {
  lang: Language
  assetId: CommodityId
  market: MarketView
  onSelectPrice: (price: number) => void
}

export function DepthBandsChart({ lang, assetId, market, onSelectPrice }: DepthBandsChartProps) {
  const t = uiCopy[lang]
  const locale = lang === 'zh' ? 'zh-CN' : 'en-US'
  const fmt = (n: number) => n.toLocaleString(locale)
  const maxQty = Math.max(1, ...market.depthBands.map((b) => b.totalQty))

  return (
    <div className="depth-card">
      <div className="depth-card-head">
        <div className="depth-title-group">
          <Layers size={15} className="icon-amber" />
          <h3>
            {getGoodName(lang, assetId)} · {t.depthTitle}
          </h3>
          <span className="chip-muted">
            {t.depthBandWidthLabel} {fmt(market.depthBandWidth)}
          </span>
        </div>
        <span className="depth-hint">{t.depthClickFill}</span>
      </div>

      <div className="depth-legend">
        <span className="legend-item">
          <i className="swatch swatch-bid" />
          {t.depthBidQty}
        </span>
        <span className="legend-item">
          <i className="swatch swatch-ask" />
          {t.depthAskQty}
        </span>
        <span className="legend-item">
          <i className="swatch swatch-official" />
          {t.depthOfficialBadge} ({fmt(market.officialPrice)})
        </span>
        <span className="legend-item">
          <i className="swatch swatch-mine" />
          {t.depthMineBadge}
        </span>
      </div>

      <div className="depth-bands-list">
        {market.depthBands.map((band) => {
          const bidPct = (band.bidQty / maxQty) * 100
          const askPct = (band.askQty / maxQty) * 100
          const targetFillPrice = band.containsOfficialPrice
            ? market.officialPrice
            : band.askQty > 0
              ? band.fromPrice
              : band.toPrice

          return (
            <button
              key={`${band.fromPrice}-${band.toPrice}`}
              type="button"
              className={`depth-band-row ${band.containsOfficialPrice ? 'is-official' : ''} ${band.playerQty > 0 ? 'has-player' : ''}`}
              onClick={() => onSelectPrice(targetFillPrice)}
            >
              <div className="band-price-col">
                <span className="band-range">
                  {fmt(band.fromPrice)}–{fmt(band.toPrice)}
                </span>
                <div className="band-badges">
                  {band.containsOfficialPrice && (
                    <span className="badge-official">
                      <Crosshair size={11} />
                      {t.depthOfficialBadge}
                    </span>
                  )}
                  {band.playerQty > 0 && (
                    <span className="badge-mine">
                      <BookmarkCheck size={11} />
                      {t.depthMineBadge} ×{band.playerQty}
                    </span>
                  )}
                </div>
              </div>

              <div className="band-bar-track" aria-hidden="true">
                {band.bidQty > 0 && (
                  <div className="band-bar-bid" style={{ width: `${Math.max(2, bidPct)}%` }} />
                )}
                {band.askQty > 0 && (
                  <div className="band-bar-ask" style={{ width: `${Math.max(2, askPct)}%` }} />
                )}
              </div>

              <div className="band-counts-col">
                <span className="cnt-bid">{band.bidQty > 0 ? `${t.depthBidQty} ${band.bidQty}` : '—'}</span>
                <span className="cnt-ask">{band.askQty > 0 ? `${t.depthAskQty} ${band.askQty}` : '—'}</span>
                <strong className="cnt-total">{band.totalQty}</strong>
              </div>
            </button>
          )
        })}
      </div>

      <div className="top-levels-strip">
        <div className="levels-side">
          <span className="levels-label bid-color">{t.colBid} (Top 5)</span>
          <div className="levels-chips">
            {market.bids.length === 0 ? (
              <span className="muted-inline">{t.depthEmpty}</span>
            ) : (
              market.bids.map((lvl, idx) => (
                <button
                  key={`b-${idx}`}
                  type="button"
                  className="level-chip bid-chip"
                  onClick={() => onSelectPrice(lvl.price)}
                >
                  <span>{fmt(lvl.price)}</span>
                  <small>×{lvl.qty}</small>
                </button>
              ))
            )}
          </div>
        </div>
        <div className="levels-side">
          <span className="levels-label ask-color">{t.colAsk} (Top 5)</span>
          <div className="levels-chips">
            {market.asks.length === 0 ? (
              <span className="muted-inline">{t.depthEmpty}</span>
            ) : (
              market.asks.map((lvl, idx) => (
                <button
                  key={`a-${idx}`}
                  type="button"
                  className="level-chip ask-chip"
                  onClick={() => onSelectPrice(lvl.price)}
                >
                  <span>{fmt(lvl.price)}</span>
                  <small>×{lvl.qty}</small>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
